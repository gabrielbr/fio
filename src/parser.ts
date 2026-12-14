// Parser for WhatsApp "Export chat" text files.
// Handles Android ("12/12/2026 22:00 - Name: text") and iOS ("[12/12/2026, 22:00:01] Name: text")
// layouts, 12h/24h clocks, d/m vs m/d dates, and attachment/deleted/edited markers
// in Portuguese, English and Spanish.

export type Kind =
  | 'text' | 'audio' | 'image' | 'video' | 'sticker' | 'document' | 'contact'
  | 'deleted' | 'omitted' | 'system';

export interface Message {
  id: number;          // index in the chat
  line: number;        // 1-based line number in the original .txt
  lineEnd: number;     // last line (multi-line messages)
  ts: number;          // epoch ms (local time as written in the export)
  date: string;        // YYYY-MM-DD
  time: string;        // HH:MM
  sender: string | null; // null = system message
  text: string;        // cleaned text, attachment marker removed
  kind: Kind;
  attachment?: string; // file name inside the zip
  edited: boolean;
}

export interface ParsedChat {
  messages: Message[];
  senders: string[];
  dateOrder: 'dmy' | 'mdy';
}

const INVIS = /[‎‏⁨⁩‪-‮﻿]/g;

const ANDROID = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s?([aApP]\.?\s?[mM]\.?)?\s[-–]\s(.*)$/;
const IOS = /^\[(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4}),? (\d{1,2}):(\d{2})(?::(\d{2}))?\s?([aApP]\.?\s?[mM]\.?)?\]\s(.*)$/;

// Android: "FILE (arquivo anexado)"; iOS: "<anexado: FILE>"
const ATTACH_ANDROID = /^(.+?\.[A-Za-z0-9]{2,5}) \((?:arquivo anexado|file attached|archivo adjunto|ficheiro anexado)\)\s*([\s\S]*)$/i;
const ATTACH_IOS = /^<(?:anexado|attached|adjunto|anexo):\s*(.+?)>\s*([\s\S]*)$/i;
const OMITTED = /^<[^>]*(omitid|omitted|oculta|ocultad|omitido)[^>]*>$|^(imagem|áudio|vídeo|figurinha|image|audio|video|sticker|gif) (ocultad[oa]|omitted|omitid[oa])$/i;
const DELETED = /^(mensagem apagada|esta mensagem foi apagada|você apagou esta mensagem|this message was deleted|you deleted this message|se eliminó este mensaje|eliminaste este mensaje)\.?$/i;
const EDITED = /\s*<(mensagem editada|this message was edited|se editó este mensaje\.?)>\s*$/i;

export function kindFromFile(name: string): Kind {
  const n = name.toLowerCase();
  if (/^(aud|ptt)-/.test(n) || /\.(opus|ogg|mp3|m4a|aac|wav|amr)$/.test(n)) return 'audio';
  if (/^stk-/.test(n) || /\.webp$/.test(n)) return 'sticker';
  if (/^vid-/.test(n) || /\.(mp4|mov|3gp|webm|mkv)$/.test(n)) return 'video';
  if (/^img-/.test(n) || /\.(jpe?g|png|gif|heic|bmp)$/.test(n)) return 'image';
  if (/\.vcf$/.test(n)) return 'contact';
  return 'document';
}

interface Raw { a: number; b: number; y: number; h: number; mi: number; ap?: string; rest: string; line: number; lineEnd: number }

export function parseChat(src: string): ParsedChat {
  const lines = src.replace(/\r\n?/g, '\n').split('\n');
  const raws: Raw[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].replace(/^[‎﻿]+/, '');
    const m = IOS.exec(l) || ANDROID.exec(l);
    if (m) {
      let y = +m[3];
      if (y < 100) y += 2000;
      raws.push({ a: +m[1], b: +m[2], y, h: +m[4], mi: +m[5], ap: m[7], rest: m[8], line: i + 1, lineEnd: i + 1 });
    } else if (raws.length) {
      const r = raws[raws.length - 1];
      r.rest += '\n' + lines[i];
      r.lineEnd = i + 1;
    }
  }
  // Decide day/month order: a first field above 12 means d/m; a second above 12 means m/d.
  let dmy = 0, mdy = 0;
  for (const r of raws) { if (r.a > 12) dmy++; if (r.b > 12) mdy++; }
  const dateOrder: 'dmy' | 'mdy' = mdy > dmy ? 'mdy' : 'dmy';

  const messages: Message[] = [];
  const senders = new Map<string, number>();
  for (const r of raws) {
    const day = dateOrder === 'dmy' ? r.a : r.b;
    const mon = dateOrder === 'dmy' ? r.b : r.a;
    let h = r.h;
    if (r.ap) { const pm = /p/i.test(r.ap); if (pm && h < 12) h += 12; if (!pm && h === 12) h = 0; }
    const ts = new Date(r.y, mon - 1, day, h, r.mi).getTime();
    const date = `${r.y}-${String(mon).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const time = `${String(h).padStart(2, '0')}:${String(r.mi).padStart(2, '0')}`;

    const rest = r.rest.replace(INVIS, '');
    let sender: string | null = null;
    let body = rest;
    const c = rest.indexOf(': ');
    // A sender name is short and sits before the first ": ". System lines have no such prefix.
    if (c > 0 && c <= 80 && !rest.slice(0, c).includes('\n')) { sender = rest.slice(0, c).trim(); body = rest.slice(c + 2); }
    else if (rest.endsWith(':') && rest.length <= 81) { sender = rest.slice(0, -1).trim(); body = ''; }

    let edited = false;
    if (EDITED.test(body)) { edited = true; body = body.replace(EDITED, ''); }
    body = body.trim();

    let kind: Kind = sender ? 'text' : 'system';
    let attachment: string | undefined;
    if (sender) {
      const am = ATTACH_ANDROID.exec(body) || ATTACH_IOS.exec(body);
      if (am) { attachment = am[1].trim(); kind = kindFromFile(attachment); body = (am[2] || '').trim(); }
      else if (OMITTED.test(body)) kind = 'omitted';
      else if (DELETED.test(body)) kind = 'deleted';
      senders.set(sender, (senders.get(sender) || 0) + 1);
    }
    messages.push({ id: messages.length, line: r.line, lineEnd: r.lineEnd, ts, date, time, sender, text: body, kind, attachment, edited });
  }
  return { messages, senders: [...senders.entries()].sort((x, y) => y[1] - x[1]).map(e => e[0]), dateOrder };
}

/** Lowercase, accent-free form used for search. */
export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
