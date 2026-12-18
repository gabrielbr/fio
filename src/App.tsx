import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Virtuoso, type VirtuosoHandle } from 'react-virtuoso';
import { fold, type Message } from './parser';
import { loadExport, mediaUrl, releaseMedia, type LoadedChat } from './zip';
import { dicts, defaultLang, type Dict, type Lang } from './i18n';
import { Transcriber, MODELS, type Transcript } from './transcriber';
import { buildPackage } from './exportPackage';
import { decodeTo16k, wavBlob } from './audio';
import { hlParts, senderColor, fmtDay, download } from './util';
import { isAudioFile, takeSharedFile, copyText, AUDIO_ACCEPT } from './share';

type TypeFilter = 'all' | 'text' | 'audio' | 'media' | 'deleted';
type Item = { kind: 'day'; date: string; at: number } | { kind: 'msg'; m: Message; rep: number; lastTime?: string; lastLine?: number };

// Set VITE_REPO_URL at build time to link the source code from the landing page.
const REPO = import.meta.env.VITE_REPO_URL as string | undefined;

const isMedia = (m: Message) => m.kind === 'image' || m.kind === 'video' || m.kind === 'sticker';

export default function App() {
  const [lang, setLang] = useState<Lang>(defaultLang);
  const t = dicts[lang];
  const [chat, setChat] = useState<LoadedChat | null>(null);
  const [audio, setAudio] = useState<File | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const open = useCallback(async (f: File) => {
    setError('');
    if (isAudioFile(f)) { releaseMedia(); setChat(null); setAudio(f); return; }
    setLoading(true);
    try { releaseMedia(); setAudio(null); setChat(await loadExport(f)); }
    catch (e) {
      const k = (e as Error).message;
      setError(k === 'no-txt' ? t.errNoTxt : k === 'no-messages' ? t.errNoMsg : t.errGeneric);
    } finally { setLoading(false); }
  }, [t]);

  // Opened from the Android share sheet: pick up the voice message the service worker parked.
  useEffect(() => { takeSharedFile().then(f => { if (f) open(f); }).catch(() => {}); }, []); // eslint-disable-line

  return (
    <div className="app">
      {chat
        ? <Workspace chat={chat} t={t} lang={lang} setLang={setLang} onClose={() => { releaseMedia(); setChat(null); }} />
        : audio
          ? <SingleAudio file={audio} t={t} lang={lang} setLang={setLang} onClose={() => setAudio(null)} />
          : <Landing t={t} lang={lang} setLang={setLang} onFile={open} loading={loading} error={error} />}
    </div>
  );
}

function LangSwitch({ lang, setLang }: { lang: Lang; setLang: (l: Lang) => void }) {
  return (
    <div className="langs" role="group" aria-label="Idioma / Language">
      {(['pt', 'en'] as Lang[]).map(l => <button key={l} aria-pressed={lang === l} onClick={() => setLang(l)}>{l.toUpperCase()}</button>)}
    </div>
  );
}

function Wordmark() {
  return <span className="wordmark" aria-label="Fio"><span>fio</span><svg viewBox="0 0 120 12" aria-hidden="true"><path d="M2 6 C 20 1, 30 11, 50 6 S 80 1, 118 6" /></svg></span>;
}

/* ---------------------------------------------------------------- Landing */

function Landing({ t, lang, setLang, onFile, loading, error }: { t: Dict; lang: Lang; setLang: (l: Lang) => void; onFile: (f: File) => void; loading: boolean; error: string }) {
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  // Phones and tablets can't drag files: ask them to choose one instead.
  const touch = useMemo(() => typeof matchMedia === 'function' && matchMedia('(hover: none)').matches, []);
  return (
    <main className="landing">
      <header className="landing-top"><Wordmark /><LangSwitch lang={lang} setLang={setLang} /></header>
      <h1>{t.tagline}</h1>
      <p className="privacy">{t.privacy}</p>
      <div
        className={'drop' + (over ? ' over' : '')}
        onDragOver={e => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={e => { e.preventDefault(); setOver(false); const f = e.dataTransfer.files[0]; if (f) onFile(f); }}
      >
        {loading ? <p className="drop-main">{t.reading}</p> : <>
          <p className="drop-main">{touch ? t.dropTouch : t.drop}</p>
          {!touch && <p className="drop-or">{t.dropOr}</p>}
          <button className="btn primary big" onClick={() => input.current?.click()}>{t.choose}</button>
          <p className="muted small drop-hint">{t.dropAccepts}</p>
        </>}
        <input ref={input} type="file" accept={'.zip,.txt,' + AUDIO_ACCEPT} hidden onChange={e => { const f = e.target.files?.[0]; if (f) onFile(f); e.target.value = ''; }} />
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="how">
        <section>
          <h2>{t.howTitle}</h2>
          <ol><li>{t.howAndroid}</li><li>{t.howIos}</li><li>{t.howSave}</li></ol>
        </section>
        <section>
          <h2>{t.howAudioTitle}</h2>
          <ol><li>{t.howAudioAndroid}</li><li>{t.howAudioOther}</li></ol>
        </section>
      </div>
      <footer className="foot"><span>{t.footer}</span>{REPO && <> <a href={REPO} rel="noopener">GitHub</a></>}</footer>
    </main>
  );
}

/* -------------------------------------------------------------- Workspace */

function Workspace({ chat, t, lang, setLang, onClose }: { chat: LoadedChat; t: Dict; lang: Lang; setLang: (l: Lang) => void; onClose: () => void }) {
  const msgs = chat.messages;
  const [people, setPeople] = useState<Set<string>>(new Set());
  const [highlight, setHighlight] = useState<string | null>(null);
  const [type, setType] = useState<TypeFilter>('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [q, setQ] = useState('');
  const [onlyHits, setOnlyHits] = useState(false);
  const [collapse, setCollapse] = useState(true);
  const [range, setRange] = useState<{ a: number | null; b: number | null }>({ a: null, b: null });
  const [hitIdx, setHitIdx] = useState(0);
  const [transcripts, setTranscripts] = useState<Map<number, Transcript>>(new Map());
  const [model, setModel] = useState<string>(MODELS[1].id);
  const [audioLang, setAudioLang] = useState<string>(lang === 'pt' ? 'portuguese' : '');
  const [status, setStatus] = useState<Transcriber['status']>({});
  const [exporting, setExporting] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const list = useRef<VirtuosoHandle>(null);

  const transcriber = useMemo(() => new Transcriber(
    (id, tr) => setTranscripts(prev => { const n = new Map(prev); n.set(id, { ...prev.get(id), ...tr }); return n; }),
    s => setStatus({ ...s }),
  ), []);
  useEffect(() => () => transcriber.dispose(), [transcriber]);

  useEffect(() => {
    const h = (e: BeforeUnloadEvent) => { if (transcripts.size) { e.preventDefault(); e.returnValue = t.leaveWarn; } };
    window.addEventListener('beforeunload', h);
    return () => window.removeEventListener('beforeunload', h);
  }, [transcripts.size, t]);

  const term = fold(q.trim());
  const searchable = useCallback((m: Message) => fold([m.sender ?? '', m.text, m.attachment ?? '', transcripts.get(m.id)?.text ?? ''].join(' ')), [transcripts]);

  const filtered = useMemo(() => msgs.filter(m =>
    (!people.size || (m.sender && people.has(m.sender))) &&
    (type === 'all' || (type === 'audio' ? m.kind === 'audio' : type === 'media' ? isMedia(m) : type === 'deleted' ? m.kind === 'deleted' : m.kind === 'text')) &&
    (!from || m.date >= from) && (!to || m.date <= to) &&
    (!onlyHits || !term || searchable(m).includes(term))
  ), [msgs, people, type, from, to, onlyHits, term, searchable]);

  const items = useMemo(() => {
    const out: Item[] = [];
    let day = '';
    for (const m of filtered) {
      const prev = out[out.length - 1];
      if (collapse && prev?.kind === 'msg' && prev.m.sender === m.sender && m.sender && prev.m.text === m.text && m.text && !m.attachment && m.date === prev.m.date && prev.m.kind === m.kind) {
        prev.rep++; prev.lastTime = m.time; prev.lastLine = m.line; continue;
      }
      if (m.date !== day) { day = m.date; out.push({ kind: 'day', date: day, at: m.id }); }
      out.push({ kind: 'msg', m, rep: 1 });
    }
    return out;
  }, [filtered, collapse]);

  const hits = useMemo(() => (term ? items.flatMap((it, i) => (it.kind === 'msg' && searchable(it.m).includes(term) ? [i] : [])) : []), [items, term, searchable]);
  useEffect(() => { setHitIdx(0); if (hits.length) list.current?.scrollToIndex({ index: hits[0], align: 'center' }); }, [term]); // eslint-disable-line
  const go = (d: number) => {
    if (!hits.length) return;
    const n = (hitIdx + d + hits.length) % hits.length;
    setHitIdx(n);
    list.current?.scrollToIndex({ index: hits[n], align: 'center', behavior: 'smooth' });
  };

  const inRange = (m: Message) => {
    const { a, b } = range;
    if (a == null && b == null) return false;
    return m.id >= (a ?? 0) && m.id <= (b ?? msgs.length - 1);
  };
  const rangeMsgs = useMemo(() => (range.a == null && range.b == null ? msgs : msgs.slice(range.a ?? 0, (range.b ?? msgs.length - 1) + 1)), [msgs, range]);
  const rangeAudios = rangeMsgs.filter(m => m.kind === 'audio' && m.attachment && chat.files.has(m.attachment));
  const pendingAudios = rangeAudios.filter(m => transcripts.get(m.id)?.status !== 'done');

  const transcribe = (m: Message) => {
    const b = m.attachment && chat.files.get(m.attachment);
    if (b) transcriber.transcribe(m.id, b, model, audioLang || null);
  };
  const updateTr = (id: number, patch: Partial<Transcript>) => setTranscripts(prev => { const n = new Map(prev); n.set(id, { ...prev.get(id)!, ...patch }); return n; });

  const togglePerson = (p: string) => setPeople(s => { const n = new Set(s); n.has(p) ? n.delete(p) : n.add(p); return n; });
  const counts = useMemo(() => { const c = new Map<string, number>(); msgs.forEach(m => m.sender && c.set(m.sender, (c.get(m.sender) || 0) + 1)); return c; }, [msgs]);
  const anyFilter = people.size || type !== 'all' || from || to;
  const rangeSet = range.a != null || range.b != null;
  const activeFilters = people.size + (type !== 'all' ? 1 : 0) + (from ? 1 : 0) + (to ? 1 : 0);
  // The filter panel covers the screen on phones: Escape closes it.
  useEffect(() => {
    if (!filtersOpen) return;
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') setFiltersOpen(false); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [filtersOpen]);

  const firstDate = msgs[0]?.date, lastDate = msgs[msgs.length - 1]?.date;

  return (
    <div className="ws">
      <header className="topbar">
        <button className="link" onClick={onClose} title={t.openOther}><Wordmark /></button>
        <div className="chatname"><b>{chat.name}</b><span>{t.messages(msgs.length)}</span></div>
        <span className="desktop-only"><LangSwitch lang={lang} setLang={setLang} /></span>
        <button className="btn primary" onClick={() => setExporting(true)}><span className="desktop-only">{t.export}</span><span className="mobile-only">{t.exportShort}</span></button>
      </header>

      <div className="body">
        <aside className={'side' + (filtersOpen ? ' open' : '')}>
          <div className="side-head mobile-only">
            <h2>{t.filtersTitle}</h2>
            <LangSwitch lang={lang} setLang={setLang} />
            <button className="btn" onClick={() => setFiltersOpen(false)}>{t.close}</button>
          </div>
          <section>
            <h3>{t.people}</h3>
            <ul className="people">
              {chat.senders.map(p => (
                <li key={p}>
                  <label><input type="checkbox" checked={people.has(p)} onChange={() => togglePerson(p)} />
                    <span className="pname" style={{ color: senderColor(p, chat.senders) }}>{p}</span><span className="muted">{counts.get(p)}</span></label>
                  <button className={'star' + (highlight === p ? ' on' : '')} aria-pressed={highlight === p} title={highlight === p ? t.highlighted : t.highlight}
                    onClick={() => setHighlight(h => (h === p ? null : p))}>{highlight === p ? '●' : '○'}</button>
                </li>
              ))}
            </ul>
          </section>
          <section>
            <h3>{t.types}</h3>
            <div className="seg">
              {(['all', 'text', 'audio', 'media', 'deleted'] as TypeFilter[]).map(k => <button key={k} aria-pressed={type === k} onClick={() => setType(k)}>{t.type[k]}</button>)}
            </div>
            <label className="toggle side-toggle"><input type="checkbox" checked={collapse} onChange={e => setCollapse(e.target.checked)} />{t.collapse}</label>
          </section>
          <section className="dates">
            <label>{t.from}<input type="date" value={from} min={firstDate} max={lastDate} onChange={e => setFrom(e.target.value)} /></label>
            <label>{t.to}<input type="date" value={to} min={firstDate} max={lastDate} onChange={e => setTo(e.target.value)} /></label>
          </section>
          {anyFilter ? <button className="btn ghost" onClick={() => { setPeople(new Set()); setType('all'); setFrom(''); setTo(''); }}>{t.clearFilters}</button> : null}
          <ModelSettings t={t} model={model} setModel={setModel} audioLang={audioLang} setAudioLang={setAudioLang} status={status} />
          <div className="side-foot mobile-only">
            <button className="btn primary wide" onClick={() => setFiltersOpen(false)}>{t.showResults(filtered.length)}</button>
          </div>
        </aside>

        <main className="main">
          <div className="searchbar">
            <button className={'btn filters-toggle' + (activeFilters ? ' on' : '')} aria-expanded={filtersOpen} onClick={() => setFiltersOpen(o => !o)}>
              {t.filters}{activeFilters ? <span className="badge">{activeFilters}</span> : null}
            </button>
            <input type="search" value={q} placeholder={t.search} onChange={e => setQ(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); go(e.shiftKey ? -1 : 1); } }} aria-label={t.search} />
            {term && <div className="searchnav">
              <span className="hitcount" aria-live="polite">{t.hits(hits.length ? hitIdx + 1 : 0, hits.length)}</span>
              <button className="btn ghost" onClick={() => go(-1)} disabled={!hits.length} aria-label={t.prevHit}>↑</button>
              <button className="btn ghost" onClick={() => go(1)} disabled={!hits.length} aria-label={t.nextHit}>↓</button>
              <label className="toggle"><input type="checkbox" checked={onlyHits} onChange={e => setOnlyHits(e.target.checked)} />{t.onlyHits}</label>
            </div>}
          </div>

          <div className={'rangebar' + (rangeSet ? ' set' : '')}>
            {rangeSet ? <>
              <span className="rlabel">{t.range}</span>
              <span>{msgs[range.a ?? 0].date.split('-').reverse().join('/')} {msgs[range.a ?? 0].time} → {msgs[range.b ?? msgs.length - 1].date.split('-').reverse().join('/')} {msgs[range.b ?? msgs.length - 1].time}</span>
              <span className="muted">{t.rangeInfo(rangeMsgs.length, rangeAudios.length)}</span>
              {pendingAudios.length > 0 && <button className="btn" onClick={() => pendingAudios.forEach(transcribe)}>{t.transcribeAll(pendingAudios.length)}</button>}
              <button className="btn ghost" onClick={() => setRange({ a: null, b: null })}>{t.clearRange}</button>
            </> : <span className="muted"><span className="desktop-only">{t.rangeNone}</span><span className="mobile-only">{t.rangeNoneShort}</span></span>}
          </div>

          <Virtuoso
            key={[...people].join('|') + type + from + to + onlyHits + collapse}
            ref={list}
            className="list"
            increaseViewportBy={400}
            data={items}
            computeItemKey={(i, it) => (it.kind === 'day' ? 'd' + it.at : 'm' + it.m.id)}
            itemContent={(i, it) => it.kind === 'day'
              ? <div className="day">{fmtDay(it.date, lang)}</div>
              : <Row it={it} chat={chat} t={t} term={term} current={hits[hitIdx] === i} highlight={highlight}
                  inRange={inRange(it.m)} isStart={range.a === it.m.id} isEnd={range.b === it.m.id}
                  onStart={() => setRange(r => ({ a: it.m.id, b: r.b != null && r.b < it.m.id ? null : r.b }))}
                  onEnd={() => setRange(r => ({ a: r.a != null && r.a > it.m.id ? null : r.a, b: it.m.id }))}
                  tr={transcripts.get(it.m.id)} onTranscribe={() => transcribe(it.m)} onUpdate={p => updateTr(it.m.id, p)} />}
          />
        </main>
      </div>

      {exporting && <ExportDialog t={t} lang={lang} chat={chat} msgs={rangeMsgs} rangeSet={rangeSet} transcripts={transcripts}
        pending={pendingAudios.length} highlight={highlight} onClose={() => setExporting(false)} />}
    </div>
  );
}

/* -------------------------------------------------------------------- Row */

function Hl({ text, term }: { text: string; term: string }) {
  return <>{hlParts(text, term).map((p, i) => (p.hit ? <mark key={i}>{p.s}</mark> : p.s))}</>;
}

interface RowProps {
  it: Extract<Item, { kind: 'msg' }>; chat: LoadedChat; t: Dict; term: string; current: boolean; highlight: string | null;
  inRange: boolean; isStart: boolean; isEnd: boolean; onStart: () => void; onEnd: () => void;
  tr?: Transcript; onTranscribe: () => void; onUpdate: (p: Partial<Transcript>) => void;
}

function Row({ it, chat, t, term, current, highlight, inRange, isStart, isEnd, onStart, onEnd, tr, onTranscribe, onUpdate }: RowProps) {
  const { m } = it;
  const cls = ['row', m.kind];
  if (!m.sender) cls.push('system');
  if (highlight && m.sender === highlight) cls.push('target');
  if (inRange) cls.push('inrange');
  if (current) cls.push('current');
  const url = m.attachment ? mediaUrl(chat, m.attachment) : undefined;
  return (
    <div className={cls.join(' ')}>
      <span className="tm">{m.time}</span>
      <div className="content">
        <span className="who" style={{ color: senderColor(m.sender, chat.senders) }}><Hl text={m.sender ?? t.system} term={term} /></span>
        <div className="tx">
          {m.kind === 'audio' && (url ? <AudioBody src={url} bytes={chat.files.get(m.attachment!)!} t={t} tr={tr} term={term} onTranscribe={onTranscribe} onUpdate={onUpdate} /> : <p className="muted">🎙 {m.attachment}, {t.noFile}</p>)}
          {(m.kind === 'image' || m.kind === 'sticker') && (url ? <img src={url} alt={m.attachment} loading="lazy" className={m.kind} /> : <p className="muted">{m.attachment}, {t.noFile}</p>)}
          {m.kind === 'video' && (url ? <video src={url} controls playsInline preload="metadata" /> : <p className="muted">{m.attachment}, {t.noFile}</p>)}
          {(m.kind === 'document' || m.kind === 'contact') && <p>📎 {url ? <a href={url} download={m.attachment}><Hl text={m.attachment!} term={term} /></a> : <>{m.attachment}, {t.noFile}</>}</p>}
          {m.kind === 'deleted' && <i className="muted">{t.deleted}</i>}
          {m.kind === 'omitted' && <i className="muted">{m.text || t.omitted}</i>}
          {m.text && m.kind !== 'deleted' && m.kind !== 'omitted' && <p className={m.sender ? '' : 'muted'}><Hl text={m.text} term={term} /></p>}
          {m.edited && <span className="muted small"> ({t.edited})</span>}
          {it.rep > 1 && <span className="rep">{t.repeated(it.rep, m.time, it.lastTime!)}</span>}
        </div>
      </div>
      <div className="aside">
        <span className="ln" title={'.txt'}>L{m.line}{it.rep > 1 ? '–' + it.lastLine : ''}</span>
        <span className="rangebtns">
          <button aria-pressed={isStart} title={t.rangeStart} aria-label={t.rangeStart} onClick={onStart}>⟦</button>
          <button aria-pressed={isEnd} title={t.rangeEnd} aria-label={t.rangeEnd} onClick={onEnd}>⟧</button>
        </span>
      </div>
    </div>
  );
}

function AudioBody({ src, bytes, t, tr, term, onTranscribe, onUpdate, big, settings }: { src: string; bytes: Uint8Array; t: Dict; tr?: Transcript; term: string; onTranscribe: () => void; onUpdate: (p: Partial<Transcript>) => void; big?: boolean; settings?: React.ReactNode }) {
  const [s, setS] = useState(src);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  // Safari can't play Ogg/Opus: decode to WAV once if the native player fails.
  const fallback = async () => { try { setS(URL.createObjectURL(wavBlob(await decodeTo16k(bytes)))); } catch { /* leave as is */ } };
  const busy = tr && ['queued', 'decoding', 'running'].includes(tr.status);
  return (
    <div className="audio">
      <audio controls preload="metadata" src={s} onError={s === src ? fallback : undefined} />
      {!tr && settings}
      {!tr && <button className={big ? 'btn primary big wide' : 'btn small'} onClick={onTranscribe}>{t.transcribe}</button>}
      {busy && <p className="muted small working">{tr!.status === 'queued' ? t.queued : tr!.status === 'decoding' ? t.decoding : t.transcribing}</p>}
      {tr?.status === 'error' && <p className="error small">{t.errGeneric} <button className="btn small" onClick={onTranscribe}>{t.retry}</button></p>}
      {tr?.status === 'done' && !editing && <div className="transcript">
        <p>“<Hl text={tr.text || ''} term={term} />”</p>
        <div className="tr-actions">
          <CopyButton text={tr.text || ''} t={t} big={big} />
          <button className="link" onClick={() => { setDraft(tr.text || ''); setEditing(true); }}>{t.edit}</button>
          {!tr.reviewed && <button className="link" onClick={() => onUpdate({ reviewed: true })}>{t.confirm}</button>}
          <span className="small muted tr-status">{tr.reviewed ? '✓ ' + t.reviewed : t.auto}</span>
        </div>
      </div>}
      {editing && <div className="transcript edit">
        <textarea value={draft} onChange={e => setDraft(e.target.value)} rows={3} autoFocus />
        <div><button className="btn small primary" onClick={() => { onUpdate({ text: draft, reviewed: true }); setEditing(false); }}>{t.save}</button>
          <button className="btn small ghost" onClick={() => setEditing(false)}>{t.cancel}</button></div>
      </div>}
    </div>
  );
}

function CopyButton({ text, t, big }: { text: string; t: Dict; big?: boolean }) {
  const [state, setState] = useState<'idle' | 'ok' | 'fail'>('idle');
  useEffect(() => {
    if (state === 'idle') return;
    const id = setTimeout(() => setState('idle'), 2000);
    return () => clearTimeout(id);
  }, [state]);
  return (
    <button className={'btn small copy' + (big ? ' primary' : '')} disabled={!text} aria-live="polite"
      onClick={async () => setState((await copyText(text)) ? 'ok' : 'fail')}>
      {state === 'ok' ? '✓ ' + t.copied : state === 'fail' ? t.copyFailed : t.copy}
    </button>
  );
}

function ModelSettings({ t, model, setModel, audioLang, setAudioLang, status }: {
  t: Dict; model: string; setModel: (m: string) => void; audioLang: string; setAudioLang: (l: string) => void; status: Transcriber['status'];
}) {
  const dlPct = status.downloading && status.downloading.total ? Math.round((100 * status.downloading.loaded) / status.downloading.total) : null;
  return (
    <section className="settings">
      <label><h3>{t.model}</h3>
        <select value={model} onChange={e => setModel(e.target.value)}>
          {MODELS.map(m => <option key={m.id} value={m.id}>{t.models[m.key]} ({m.size})</option>)}
        </select>
      </label>
      <label><h3>{t.language}</h3>
        <select value={audioLang} onChange={e => setAudioLang(e.target.value)}>
          <option value="">{t.langAuto}</option>
          <option value="portuguese">Português</option><option value="english">English</option><option value="spanish">Español</option>
        </select>
      </label>
      <p className="muted small" aria-live="polite">
        {dlPct != null ? t.downloading(dlPct) : status.ready ? t.modelReady(status.ready.device) : t.modelNote}
      </p>
    </section>
  );
}

/* ----------------------------------------------------------- Single audio */

function SingleAudio({ file, t, lang, setLang, onClose }: { file: File; t: Dict; lang: Lang; setLang: (l: Lang) => void; onClose: () => void }) {
  const [bytes, setBytes] = useState<Uint8Array | null>(null);
  const [tr, setTr] = useState<Transcript | undefined>();
  const [model, setModel] = useState<string>(MODELS[1].id);
  const [audioLang, setAudioLang] = useState<string>(lang === 'pt' ? 'portuguese' : '');
  const [status, setStatus] = useState<Transcriber['status']>({});
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(url), [url]);
  useEffect(() => {
    let live = true;
    setBytes(null); setTr(undefined);
    file.arrayBuffer().then(b => { if (live) setBytes(new Uint8Array(b)); });
    return () => { live = false; };
  }, [file]);

  const transcriber = useMemo(() => new Transcriber(
    (_id, x) => setTr(prev => ({ ...prev, ...x })),
    s => setStatus({ ...s }),
  ), []);
  useEffect(() => () => transcriber.dispose(), [transcriber]);

  const size = file.size < 1024 * 1024 ? `${Math.max(1, Math.round(file.size / 1024))} KB` : `${(file.size / 1024 / 1024).toFixed(1)} MB`;
  return (
    <main className="landing single">
      <header className="landing-top">
        <button className="link plain" onClick={onClose} title={t.openOther}><Wordmark /></button>
        <LangSwitch lang={lang} setLang={setLang} />
      </header>
      <h1>{t.singleTitle}</h1>
      <p className="privacy">{t.singlePrivacy}</p>
      <div className="card">
        <p className="fname"><b>{file.name}</b> <span className="muted small">{size}</span></p>
        {bytes
          ? <AudioBody src={url} bytes={bytes} t={t} tr={tr} term="" big
              settings={<ModelSettings t={t} model={model} setModel={setModel} audioLang={audioLang} setAudioLang={setAudioLang} status={status} />}
              onTranscribe={() => transcriber.transcribe(0, bytes, model, audioLang || null)}
              onUpdate={p => setTr(prev => ({ ...prev!, ...p }))} />
          : <p className="muted">{t.reading}</p>}
        {tr && tr.status !== 'done' && <p className="muted small" aria-live="polite">
          {status.downloading && status.downloading.total ? t.downloading(Math.round((100 * status.downloading.loaded) / status.downloading.total)) : ''}
        </p>}
      </div>
      {tr?.status === 'done' && <p className="muted small">{t.singleCheck}</p>}
      <p><button className="btn ghost back" onClick={onClose}>← {t.singleAnother}</button></p>
    </main>
  );
}

/* ----------------------------------------------------------------- Export */

function ExportDialog({ t, lang, chat, msgs, rangeSet, transcripts, pending, highlight, onClose }: {
  t: Dict; lang: Lang; chat: LoadedChat; msgs: Message[]; rangeSet: boolean; transcripts: Map<number, Transcript>; pending: number; highlight: string | null; onClose: () => void;
}) {
  const first = msgs[0];
  const [title, setTitle] = useState(`${chat.name}, ${first ? fmtDay(first.date, lang) : ''}`);
  const [notes, setNotes] = useState('');
  const [state, setState] = useState<'idle' | 'busy' | 'done' | 'error'>('idle');
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  const go = async () => {
    setState('busy');
    try {
      const { blob, name } = await buildPackage({ chat, msgs, transcripts, title, notes, highlight, lang });
      download(blob, name); setState('done');
    } catch (e) { console.error(e); setState('error'); }
  };
  return (
    <dialog ref={ref} className="dialog" onClose={onClose}>
      <h2>{t.exportTitle}</h2>
      {!rangeSet && <p className="muted">{t.exportWhole}</p>}
      <p className="muted">{t.rangeInfo(msgs.length, msgs.filter(m => m.kind === 'audio').length)}</p>
      <label>{t.reportTitle}<input value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label>{t.reportNotes}<textarea rows={3} value={notes} onChange={e => setNotes(e.target.value)} /></label>
      {pending > 0 && <p className="notice">{t.untranscribed(pending)}</p>}
      {state === 'done' && <p className="ok" role="status">{t.exportDone}</p>}
      {state === 'error' && <p className="error" role="alert">{t.errGeneric}</p>}
      <div className="actions">
        <button className="btn ghost" onClick={() => ref.current?.close()}>{t.cancel}</button>
        <button className="btn primary" disabled={state === 'busy' || !title.trim()} onClick={go}>{state === 'busy' ? t.exporting : t.exportGo}</button>
      </div>
    </dialog>
  );
}
