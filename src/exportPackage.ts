// Builds the evidence package: a folder (zipped) that a school, lawyer or police officer can open
// without any software. Mirrors the hand-made package this project started from.
import { zip, strToU8 } from 'fflate';
import type { Message } from './parser';
import type { Transcript } from './transcriber';
import type { LoadedChat } from './zip';
import { buildReport } from './report';
import type { Lang } from './i18n';

const SUB: Record<string, string> = { audio: 'audios', video: 'videos', image: 'imagens', sticker: 'figurinhas', document: 'documentos', contact: 'contatos' };

// Keep file names safe on Windows, macOS and pen drives (FAT32).
export const safeName = (s: string) => s.normalize('NFC').replace(/[^\p{L}\p{N} ._-]+/gu, '').replace(/\s+/g, ' ').trim().slice(0, 80) || 'conversa';

async function sha256(b: Uint8Array) {
  const h = await crypto.subtle.digest('SHA-256', b as BufferSource);
  return [...new Uint8Array(h)].map(x => x.toString(16).padStart(2, '0')).join('');
}

const README = {
  pt: (title: string, n: number, a: number) => `LEIA-ME — ${title}

COMO ABRIR
Dê dois cliques em "1 - ABRIR ESTE ARQUIVO - Relatorio.html".
Ele abre no navegador (Chrome, Edge, Firefox ou Safari) e funciona sem internet.
Tudo está dentro desse único arquivo: ${n} mensagens, ${a} áudios com transcrição,
imagens, vídeos e uma busca no topo (palavra, nome, tipo de mensagem, pessoa).

AVISOS
- Transcrições automáticas podem ter erros. Sempre ouça o áudio.
  As marcadas como "revisada por uma pessoa" foram conferidas.
- "Enviado por" indica quem postou no grupo, não necessariamente quem fala.
- A exportação do WhatsApp não inclui reações nem mensagens de visualização única.

OUTROS ARQUIVOS
3 - Transcricoes.txt          todas as transcrições em texto simples
arquivos_originais/           os arquivos como saíram do WhatsApp, sem alteração
  conversa/                   o .txt completo da conversa exportada
                              (os números "L1234" do relatório são as linhas deste arquivo)
  verificacao_SHA256.txt      códigos SHA-256 para confirmar que nada foi alterado

Gerado com Fio, ferramenta de código aberto que funciona no navegador.
`,
  en: (title: string, n: number, a: number) => `README — ${title}

HOW TO OPEN
Double-click "1 - ABRIR ESTE ARQUIVO - Relatorio.html" (open this file - report).
It opens in any browser (Chrome, Edge, Firefox or Safari) and works offline.
Everything is inside that one file: ${n} messages, ${a} voice messages with transcripts,
images, video and a search bar at the top.

NOTES
- Automatic transcripts can be wrong. Always listen to the audio.
  Those marked "reviewed by a person" were checked.
- "Sent by" means who posted it, not necessarily who is speaking.
- WhatsApp exports do not include reactions or view-once messages.

OTHER FILES
3 - Transcricoes.txt          all transcripts as plain text
arquivos_originais/           the files exactly as exported from WhatsApp
  conversa/                   the full exported chat .txt ("L1234" in the report = line numbers here)
  verificacao_SHA256.txt      SHA-256 checksums to confirm nothing was changed

Made with Fio, an open-source tool that runs in the browser.
`,
};

export interface ExportInput {
  chat: LoadedChat; msgs: Message[]; transcripts: Map<number, Transcript>;
  title: string; notes: string; highlight: string | null; lang: Lang;
}

export async function buildPackage(inp: ExportInput): Promise<{ blob: Blob; name: string }> {
  const { chat, msgs, transcripts, title, lang } = inp;
  const first = msgs[0], last = msgs[msgs.length - 1];
  const folder = safeName(`Fio ${chat.name} ${first?.date ?? ''}${last && last.date !== first.date ? ' a ' + last.date : ''}`);
  const files: Record<string, Uint8Array> = {};
  const put = (p: string, b: Uint8Array) => { files[`${folder}/${p}`] = b; };

  put('1 - ABRIR ESTE ARQUIVO - Relatorio.html', strToU8(buildReport(inp)));
  const audios = msgs.filter(m => m.kind === 'audio');
  put('2 - LEIA-ME.txt', strToU8(README[lang](title, msgs.length, audios.length)));

  const lines: string[] = [title, chat.name, ''];
  audios.forEach((m, i) => {
    const tr = transcripts.get(m.id);
    lines.push(`${String(i + 1).padStart(2, '0')}  ${m.date} ${m.time}  ${m.sender ?? ''}  (${m.attachment ?? ''}, L${m.line})`);
    lines.push(tr?.status === 'done' ? `    "${tr.text}"${tr.reviewed ? '  [revisada / reviewed]' : '  [automática / automatic]'}` : '    —');
    lines.push('');
  });
  put('3 - Transcricoes.txt', strToU8(lines.join('\r\n')));

  const originals: [string, Uint8Array][] = [[`conversa/${chat.txtName}`, chat.txtBytes]];
  const seen = new Set<string>();
  for (const m of msgs) if (m.attachment && chat.files.has(m.attachment) && !seen.has(m.attachment)) {
    seen.add(m.attachment);
    originals.push([`${SUB[m.kind] || 'outros'}/${m.attachment}`, chat.files.get(m.attachment)!]);
  }
  const sums: string[] = [];
  for (const [p, b] of originals) { put(`arquivos_originais/${p}`, b); sums.push(`${await sha256(b)}  ${p}`); }
  put('arquivos_originais/verificacao_SHA256.txt', strToU8(sums.join('\r\n') + '\r\n'));

  const data = await new Promise<Uint8Array>((res, rej) => zip(files, { level: 6 }, (e, d) => (e ? rej(e) : res(d))));
  return { blob: new Blob([data as BlobPart], { type: 'application/zip' }), name: folder + '.zip' };
}
