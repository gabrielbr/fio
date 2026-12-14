// Builds the self-contained report: one .html file with every message of the selection,
// media embedded, transcripts, search and filters. Opens offline in any browser.
import type { Message } from './parser';
import type { Transcript } from './transcriber';
import type { LoadedChat } from './zip';
import { mimeOf } from './zip';
import type { Lang } from './i18n';

const R = {
  pt: {
    warn: 'Este material pode conter conteúdo ofensivo ou ameaçador.',
    note: 'Transcrições automáticas podem ter erros: sempre ouça o áudio. As marcadas como revisadas foram conferidas por uma pessoa. “Enviado por” indica quem postou no grupo, não necessariamente quem fala. A exportação do WhatsApp não inclui reações nem mensagens de visualização única. Os arquivos originais estão na pasta arquivos_originais, ao lado deste relatório.',
    audios: 'Áudios', media: 'Imagens e vídeos', timeline: 'Linha do tempo completa',
    search: 'Buscar palavra, nome ou trecho', all: 'Tudo', text: 'Texto', everyone: 'Todas as pessoas',
    none: 'Nada encontrado.', sentBy: 'enviado por', line: 'linha', alt: 'Sem transcrição', reviewed: 'revisada por uma pessoa', auto: 'transcrição automática',
    msgs: 'mensagens', audN: 'áudios', medN: 'imagens e vídeos', ctx: 'Ver onde está na conversa', jump: 'Abrir na linha do tempo',
    deleted: 'Mensagem apagada', omitted: 'Mídia não incluída na exportação', system: 'aviso do WhatsApp', edited: 'editada', noFile: 'arquivo não incluído na exportação',
    hl: 'mensagem de', legendAudio: 'áudio', legendMedia: 'imagem ou vídeo', legendLine: 'L = linha no .txt original', of: 'de', occ: 'ocorrências', notes: 'Observações',
    generated: (d: string) => `Gerado com Fio em ${d}.`,
  },
  en: {
    warn: 'This material may contain offensive or threatening content.',
    note: 'Automatic transcripts can be wrong: always listen to the audio. Those marked as reviewed were checked by a person. “Sent by” means who posted it in the group, not necessarily who is speaking. WhatsApp exports do not include reactions or view-once messages. The original files are in the arquivos_originais folder next to this report.',
    audios: 'Voice messages', media: 'Images and video', timeline: 'Full timeline',
    search: 'Search a word, name or phrase', all: 'All', text: 'Text', everyone: 'Everyone',
    none: 'No matches.', sentBy: 'sent by', line: 'line', alt: 'Not transcribed', reviewed: 'reviewed by a person', auto: 'automatic transcript',
    msgs: 'messages', audN: 'voice messages', medN: 'images and video', ctx: 'Show where it is in the chat', jump: 'Open in the timeline',
    deleted: 'Deleted message', omitted: 'Media not included in the export', system: 'WhatsApp notice', edited: 'edited', noFile: 'file not included in the export',
    hl: 'message from', legendAudio: 'voice message', legendMedia: 'image or video', legendLine: 'L = line in the original .txt', of: 'of', occ: 'matches', notes: 'Notes',
    generated: (d: string) => `Generated with Fio on ${d}.`,
  },
};

const esc = (s: string) => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!));
const b64 = (u: Uint8Array) => { let s = ''; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const fmtDate = (d: string, lang: Lang) => new Date(d + 'T12:00').toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export interface ReportInput {
  chat: LoadedChat; msgs: Message[]; transcripts: Map<number, Transcript>;
  title: string; notes: string; highlight: string | null; lang: Lang;
}

export function buildReport({ chat, msgs, transcripts, title, notes, highlight, lang }: ReportInput): string {
  const t = R[lang];
  const media: Record<string, string> = {};
  for (const m of msgs) if (m.attachment && chat.files.has(m.attachment) && ['audio', 'video', 'image', 'sticker'].includes(m.kind))
    media[m.attachment] = `data:${mimeOf(m.attachment)};base64,` + b64(chat.files.get(m.attachment)!);

  const audios = msgs.filter(m => m.kind === 'audio');
  const visuals = msgs.filter(m => ['video', 'image', 'sticker'].includes(m.kind) && m.attachment && media[m.attachment]);
  const who = (m: Message) => esc(m.sender || t.system);
  const trText = (m: Message) => { const tr = transcripts.get(m.id); return tr?.status === 'done' ? tr.text || '' : ''; };

  const body = (m: Message, linked: boolean) => {
    const f = m.attachment;
    const has = f && media[f];
    let h = '';
    if (m.kind === 'audio') {
      const k = audios.indexOf(m) + 1, tx = trText(m);
      h = `<${linked ? `a href="#a${k}"` : 'span'} class="pill">🎙 ${t.audios.replace(/s$/, '')} ${String(k).padStart(2, '0')}</${linked ? 'a' : 'span'}>` + (tx ? `<span class="snip">“${esc(tx)}”</span>` : '');
    } else if (m.kind === 'video' && has) h = `<video controls playsinline preload="metadata" data-m="${esc(f!)}"></video>`;
    else if ((m.kind === 'image' || m.kind === 'sticker') && has) h = `<img loading="lazy" alt="${esc(f!)}" data-m="${esc(f!)}">`;
    else if (f) h = `<span class="sys">📎 ${esc(f)}${has ? '' : ` (${t.noFile})`}</span>`;
    else if (m.kind === 'deleted') h = `<i class="sys">${t.deleted}</i>`;
    else if (m.kind === 'omitted') h = `<i class="sys">${esc(m.text) || t.omitted}</i>`;
    if (m.text && m.kind !== 'omitted' && m.kind !== 'deleted') h += (h ? '<br>' : '') + esc(m.text);
    if (m.edited) h += ` <i class="sys">(${t.edited})</i>`;
    return h || '<i class="sys">—</i>';
  };
  const kindOf = (m: Message) => (m.kind === 'audio' ? 'audio' : ['video', 'image', 'sticker'].includes(m.kind) ? 'media' : 'text');
  const row = (m: Message, opts: { id?: boolean; cur?: Message; linked?: boolean } = {}) => {
    const cls = ['msg', kindOf(m)];
    if (!m.sender) cls.push('system');
    if (highlight && m.sender === highlight) cls.push('target');
    if (opts.cur === m) cls.push('current');
    return `<div${opts.id ? ` id="t${m.line}"` : ''} class="${cls.join(' ')}" data-kind="${kindOf(m)}" data-who="${esc(m.sender || '')}"><span class="tm">${m.time}</span><span class="who">${who(m)}</span><span class="tx">${body(m, opts.linked !== false)}</span><span class="ln">L${m.line}</span></div>`;
  };

  // Timeline grouped by day
  let tl = '', day = '';
  for (const m of msgs) {
    if (m.date !== day) { day = m.date; tl += `<div class="day">${esc(fmtDate(day, lang))}</div>`; }
    tl += row(m, { id: true });
  }
  const cards = audios.map((m, i) => {
    const k = i + 1, tr = transcripts.get(m.id), idx = msgs.indexOf(m);
    const ctx = msgs.slice(Math.max(0, idx - 4), idx + 5).map(x => row(x, { cur: m, linked: false })).join('');
    const has = m.attachment && media[m.attachment];
    const txt = tr?.status === 'done' && tr.text
      ? `<p class="tr">“${esc(tr.text)}”</p><p class="meta">${tr.reviewed ? '✓ ' + t.reviewed : t.auto}${tr.model ? ` (${esc(tr.model.split('/').pop()!)})` : ''}</p>`
      : `<p class="meta">${t.alt}</p>`;
    return `<article class="card" id="a${k}" data-who="${esc(m.sender || '')}">
<header><span class="num">${String(k).padStart(2, '0')}</span><div><b>${m.time}</b>, ${esc(fmtDate(m.date, lang))}<br>${t.sentBy} <b>${who(m)}</b><br><small>${esc(m.attachment || '')}, ${t.line} ${m.line}</small></div></header>
${has ? `<audio controls preload="metadata" data-m="${esc(m.attachment!)}"></audio>` : `<p class="meta">${t.noFile}</p>`}
${txt}
<details><summary>${t.ctx}</summary><div class="ctx">${ctx}</div><a class="jump" href="#t${m.line}">${t.jump}</a></details></article>`;
  }).join('');
  const gallery = visuals.map(m => `<a class="g" href="#t${m.line}">${m.kind === 'video' ? `<video muted playsinline preload="metadata" data-m="${esc(m.attachment!)}"></video>` : `<img loading="lazy" alt="" data-m="${esc(m.attachment!)}">`}<span>${m.time}, ${who(m)}</span></a>`).join('');
  const senders = [...new Set(msgs.map(m => m.sender).filter(Boolean))] as string[];
  const first = msgs[0], last = msgs[msgs.length - 1];
  const span = first ? (first.date === last.date ? `${fmtDate(first.date, lang)}, ${first.time}–${last.time}` : `${fmtDate(first.date, lang)} ${first.time} – ${fmtDate(last.date, lang)} ${last.time}`) : '';

  return `<!DOCTYPE html>
<html lang="${lang === 'pt' ? 'pt-BR' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<style>${REPORT_CSS}</style></head>
<body><div class="wrap">
<h1>${esc(title)}</h1>
<p class="sub">${esc(chat.name)}. ${esc(span)}</p>
<div class="warn">${t.warn}</div>
${notes.trim() ? `<div class="notes"><b>${t.notes}</b><p>${esc(notes).replace(/\n/g, '<br>')}</p></div>` : ''}
<div class="facts"><div><b>${msgs.length}</b>${t.msgs}</div><div><b>${audios.length}</b>${t.audN}</div><div><b>${visuals.length}</b>${t.medN}</div></div>
<p class="note">${t.note}</p>
<div class="legend"><span><i class="sw a"></i>${t.legendAudio}</span><span><i class="sw m"></i>${t.legendMedia}</span>${highlight ? `<span><i class="sw h"></i>${t.hl} ${esc(highlight)}</span>` : ''}<span>${t.legendLine}</span></div>
<div class="bar"><div class="row1"><input id="q" type="search" placeholder="${t.search}" autocomplete="off"><button id="prev" aria-label="previous">↑</button><button id="next" aria-label="next">↓</button></div>
<div class="row2"><button class="chip on" data-k="all">${t.all}</button><button class="chip" data-k="audio">${t.audios}</button><button class="chip" data-k="media">${t.media}</button><button class="chip" data-k="text">${t.text}</button>
<select id="who"><option value="">${t.everyone}</option>${senders.map(s => `<option>${esc(s)}</option>`).join('')}</select><span id="count"></span></div></div>
${audios.length ? `<nav class="toc" id="toc">${audios.map((m, i) => `<a href="#a${i + 1}">${String(i + 1).padStart(2, '0')}, ${m.time}</a>`).join('')}</nav><section id="sec-aud"><h2>${t.audios}</h2>${cards}</section>` : ''}
${visuals.length ? `<section id="sec-gal"><h2>${t.media}</h2><div class="gallery">${gallery}</div></section>` : ''}
<section id="sec-tl"><h2>${t.timeline}</h2><div class="timeline" id="tl">${tl}</div><div class="empty hidden" id="none">${t.none}</div></section>
<p class="foot">${t.generated(new Date().toLocaleString(lang === 'pt' ? 'pt-BR' : 'en'))}</p>
</div>
<script>const M=${JSON.stringify(media)};const T=${JSON.stringify({ of: t.of, occ: t.occ, msgs: t.msgs })};${REPORT_JS}</script>
</body></html>`;
}

const REPORT_CSS = `:root{--bg:#E9EDEA;--card:#fff;--ink:#15262B;--mut:#56666A;--line:#CDD5D2;--mk:#F5D04A;--aud:#E1EAF4;--med:#E6F0E4;--tgt:#15262B}
*{box-sizing:border-box}html{scroll-padding-top:96px}
body{margin:0;background:var(--bg);color:var(--ink);font:16px/1.55 "Atkinson Hyperlegible",system-ui,-apple-system,"Segoe UI",Roboto,"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif}
.wrap{max-width:780px;margin:0 auto;padding:24px 16px 80px}h1{font-size:1.75rem;line-height:1.2;margin:0 0 6px}h2{font-size:1.15rem;margin:36px 0 12px}
.sub{color:var(--mut);margin:0 0 16px}.warn{background:#fff;border-left:5px solid var(--ink);padding:10px 14px;border-radius:4px}
.notes{background:#fff;border:1px solid var(--line);border-radius:8px;padding:10px 14px;margin-top:10px}.notes p{margin:4px 0 0}
.note{font-size:.9rem;color:var(--mut)}.facts{display:flex;flex-wrap:wrap;gap:8px;margin:14px 0}.facts div{background:#fff;border:1px solid var(--line);border-radius:8px;padding:8px 12px;color:var(--mut);font-size:.88rem}.facts b{display:block;color:var(--ink);font-size:1.25rem}
.legend{display:flex;flex-wrap:wrap;gap:12px;font-size:.84rem;color:var(--mut)}.legend span{display:inline-flex;gap:6px;align-items:center}.sw{width:14px;height:14px;border-radius:3px;display:inline-block}.sw.a{background:var(--aud)}.sw.m{background:var(--med)}.sw.h{background:#fff;border-left:4px solid var(--tgt)}
.bar{position:sticky;top:0;z-index:5;background:var(--bg);padding:10px 16px 8px;margin:14px -16px 0;border-bottom:1px solid var(--line)}
.row1{display:flex;gap:6px}.bar input{flex:1;min-width:0;font:inherit;padding:9px 12px;border:1px solid #b9c3c0;border-radius:8px;background:#fff}
.bar button{font:inherit;font-weight:700;border:1px solid #b9c3c0;background:#fff;border-radius:8px;padding:0 12px;cursor:pointer}
.row2{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;align-items:center;font-size:.86rem}.chip{border-radius:999px!important;padding:4px 12px!important;font-weight:400!important}.chip.on{background:var(--ink)!important;color:#fff;border-color:var(--ink)!important}
select{font:inherit;font-size:.86rem;padding:5px 6px;border:1px solid #b9c3c0;border-radius:6px;background:#fff;max-width:50vw}#count{margin-left:auto;color:var(--mut)}
:focus-visible{outline:3px solid var(--ink);outline-offset:2px}
.hit{background:linear-gradient(transparent 12%,var(--mk) 12%,var(--mk) 88%,transparent 88%);border-radius:2px}.hit.now{box-shadow:0 0 0 2px var(--ink)}.hidden{display:none!important}
nav.toc{display:flex;flex-wrap:wrap;gap:6px;margin:14px 0 0}nav.toc a{font-weight:700;font-size:.84rem;text-decoration:none;color:var(--ink);background:#fff;border:1px solid var(--line);border-radius:6px;padding:4px 8px;font-variant-numeric:tabular-nums}
.card{background:#fff;border:1px solid var(--line);border-radius:10px;padding:14px 16px;margin:12px 0}.card:target{box-shadow:0 0 0 3px var(--ink)}
.card header{display:flex;gap:12px}.num{font-weight:700;font-size:1.1rem;background:var(--ink);color:#fff;border-radius:6px;padding:2px 8px;height:fit-content;font-variant-numeric:tabular-nums}.card small{color:var(--mut);word-break:break-all}
audio{width:100%;margin:12px 0 4px}.tr{font-size:1.1rem;margin:8px 0 2px}.meta{font-size:.84rem;color:var(--mut);margin:2px 0}
details{margin-top:8px;border-top:1px solid var(--line);padding-top:6px}summary{cursor:pointer;font-weight:700;font-size:.9rem}.jump{display:inline-block;margin-top:6px;font-size:.88rem;color:var(--ink)}
.gallery{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:10px}.g{display:block;background:#fff;border:1px solid var(--line);border-radius:10px;padding:6px;text-decoration:none;color:var(--mut);font-size:.8rem}
.g img,.g video{width:100%;aspect-ratio:1;object-fit:contain;background:#f0f2f1;border-radius:6px;display:block}.g span{display:block;margin-top:4px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.timeline{background:#fff;border:1px solid var(--line);border-radius:10px;padding:6px}.day{position:sticky;top:96px;background:#fff;font-weight:700;font-size:.88rem;padding:8px;border-bottom:1px solid var(--line);z-index:1}
.msg{display:grid;grid-template-columns:48px minmax(0,130px) 1fr auto;gap:8px;padding:6px 8px;border-radius:6px;font-size:.93rem;border-left:4px solid transparent}
.msg.audio{background:var(--aud)}.msg.media{background:var(--med)}.msg.system{color:var(--mut);font-style:italic}.msg.target{border-left-color:var(--tgt)}.msg.current,.msg:target{box-shadow:inset 0 0 0 2px var(--ink)}
.msg img{display:block;max-width:150px;max-height:150px;border-radius:6px;margin-top:2px}.msg video{display:block;width:100%;max-width:260px;border-radius:8px;background:#000}
.tm,.ln{font-size:.82rem;color:var(--mut);font-variant-numeric:tabular-nums}.who{font-weight:700;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.tx{white-space:pre-wrap;word-break:break-word}
.pill{display:inline-block;font-weight:700;font-size:.82rem;background:#fff;border:1px solid var(--line);border-radius:999px;padding:1px 8px;color:var(--ink);text-decoration:none}.snip{display:block;font-style:italic;margin-top:2px}.sys{color:var(--mut)}
.empty{padding:20px;text-align:center;color:var(--mut)}.foot{color:var(--mut);font-size:.82rem;margin-top:30px}
@media(max-width:560px){.msg{grid-template-columns:44px 1fr auto}.msg .tx{grid-column:1/-1;padding-left:52px}}
@media print{.bar,audio,video,nav.toc,summary{display:none}details>*{display:block}.card{break-inside:avoid}.day{position:static}}`;

const REPORT_JS = `document.querySelectorAll('[data-m]').forEach(e=>{const s=M[e.dataset.m];if(s)e.src=s});
const norm=s=>s.normalize('NFD').replace(/[\\u0300-\\u036f]/g,'').toLowerCase();
const q=document.getElementById('q'),who=document.getElementById('who'),cnt=document.getElementById('count');
const cards=[...document.querySelectorAll('.card')],rows=[...document.querySelectorAll('#tl .msg')],days=[...document.querySelectorAll('#tl .day')];
let kind='all',hits=[],cur=-1;
document.querySelectorAll('.chip').forEach(c=>c.onclick=()=>{document.querySelectorAll('.chip').forEach(x=>x.classList.remove('on'));c.classList.add('on');kind=c.dataset.k;run()});
function clearHL(){document.querySelectorAll('span.hit').forEach(h=>h.replaceWith(document.createTextNode(h.textContent)));document.body.normalize()}
function hl(el,term){const w=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),ns=[];while(w.nextNode())ns.push(w.currentNode);
ns.forEach(t=>{const raw=t.nodeValue,low=norm(raw);let i=low.indexOf(term);if(i<0)return;const f=document.createDocumentFragment();let last=0;
while(i>=0){f.append(raw.slice(last,i));const s=document.createElement('span');s.className='hit';s.textContent=raw.slice(i,i+term.length);f.append(s);last=i+term.length;i=low.indexOf(term,last)}f.append(raw.slice(last));t.replaceWith(f)})}
function run(){const term=norm(q.value.trim()),w=who.value;let shown=0;clearHL();
cards.forEach(c=>{const ok=(kind==='all'||kind==='audio')&&(!w||c.dataset.who===w)&&(!term||norm(c.textContent).includes(term));c.classList.toggle('hidden',!ok);if(ok&&term)hl(c,term)});
rows.forEach(r=>{const ok=(kind==='all'||r.dataset.kind===kind)&&(!w||r.dataset.who===w)&&(!term||norm(r.textContent).includes(term));r.classList.toggle('hidden',!ok);if(ok){shown++;if(term)hl(r,term)}});
const f=term||w||kind!=='all';days.forEach(d=>d.classList.toggle('hidden',!!f));
['sec-gal','toc'].forEach(id=>{const e=document.getElementById(id);if(e)e.classList.toggle('hidden',!!f)});
const a=document.getElementById('sec-aud');if(a)a.classList.toggle('hidden',kind!=='all'&&kind!=='audio');
document.getElementById('none').classList.toggle('hidden',shown>0);hits=[...document.querySelectorAll('span.hit')];cur=-1;
cnt.textContent=f?(term?hits.length+' '+T.occ+', ':'')+shown+' '+T.msgs:''}
function go(d){if(!hits.length)return;if(cur>=0)hits[cur].classList.remove('now');cur=(cur+d+hits.length)%hits.length;const h=hits[cur];h.classList.add('now');const det=h.closest('details');if(det)det.open=true;h.scrollIntoView({block:'center',behavior:'smooth'});cnt.textContent=(cur+1)+' '+T.of+' '+hits.length+' '+T.occ}
let tmo;q.addEventListener('input',()=>{clearTimeout(tmo);tmo=setTimeout(run,150)});
q.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();go(e.shiftKey?-1:1)}});
who.onchange=run;document.getElementById('next').onclick=()=>go(1);document.getElementById('prev').onclick=()=>go(-1);`;
