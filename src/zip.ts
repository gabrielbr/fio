import { unzip, strFromU8 } from 'fflate';
import { parseChat, type ParsedChat } from './parser';

export interface LoadedChat extends ParsedChat {
  name: string;                       // chat name taken from the .txt file name
  txtName: string;
  txtBytes: Uint8Array;               // the original .txt, untouched, for the evidence package
  files: Map<string, Uint8Array>;     // every media file in the export, by base name
}

const unzipAsync = (data: Uint8Array) =>
  new Promise<Record<string, Uint8Array>>((res, rej) => unzip(data, (err, out) => (err ? rej(err) : res(out))));

const base = (p: string) => p.split('/').pop() || p;

/** Guess the chat name from the export's file name ("Conversa do WhatsApp com X.txt", "WhatsApp Chat with X.txt", "_chat.txt"). */
export function chatNameFrom(file: string, fallback: string) {
  const n = base(file).replace(/\.txt$/i, '');
  const m = /^(?:conversa do whatsapp com|whatsapp chat (?:with|-)|chat de whatsapp con)\s+(.+)$/i.exec(n);
  if (m) return m[1];
  if (n === '_chat') return fallback.replace(/\.zip$/i, '').replace(/^(whatsapp chat - |conversa do whatsapp com )/i, '');
  return n;
}

export async function loadExport(file: File): Promise<LoadedChat> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (/\.txt$/i.test(file.name)) {
    const parsed = parseChat(strFromU8(bytes));
    return { ...parsed, name: chatNameFrom(file.name, file.name), txtName: file.name, txtBytes: bytes, files: new Map() };
  }
  const entries = await unzipAsync(bytes);
  const names = Object.keys(entries).filter(n => !n.endsWith('/') && !n.startsWith('__MACOSX'));
  const txts = names.filter(n => /\.txt$/i.test(n));
  if (!txts.length) throw new Error('no-txt');
  // Prefer the chat log itself over other .txt attachments people sometimes send.
  const txt = txts.find(n => /^(_chat|conversa do whatsapp|whatsapp chat|chat de whatsapp)/i.test(base(n))) || txts.sort((a, b) => entries[b].length - entries[a].length)[0];
  const parsed = parseChat(strFromU8(entries[txt]));
  if (!parsed.messages.length) throw new Error('no-messages');
  const files = new Map<string, Uint8Array>();
  for (const n of names) if (n !== txt) files.set(base(n), entries[n]);
  return { ...parsed, name: chatNameFrom(txt, file.name), txtName: base(txt), txtBytes: entries[txt], files };
}

const MIME: Record<string, string> = {
  opus: 'audio/ogg', ogg: 'audio/ogg', mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', amr: 'audio/amr',
  mp4: 'video/mp4', mov: 'video/quicktime', '3gp': 'video/3gpp', webm: 'video/webm',
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', heic: 'image/heic',
  pdf: 'application/pdf', vcf: 'text/vcard', txt: 'text/plain',
};
export const mimeOf = (name: string) => MIME[name.split('.').pop()!.toLowerCase()] || 'application/octet-stream';

const urls = new Map<string, string>();
export function mediaUrl(chat: LoadedChat, name: string): string | undefined {
  if (urls.has(name)) return urls.get(name);
  const b = chat.files.get(name);
  if (!b) return undefined;
  const u = URL.createObjectURL(new Blob([b as BlobPart], { type: mimeOf(name) }));
  urls.set(name, u);
  return u;
}
export function releaseMedia() { urls.forEach(u => URL.revokeObjectURL(u)); urls.clear(); }
