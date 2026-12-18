// Single-audio mode: open one voice message (picked, dropped, or shared from WhatsApp) and transcribe it.

const AUDIO_EXT = /\.(opus|ogg|oga|m4a|mp3|aac|wav|amr|weba|webm|flac)$/i;
export const AUDIO_ACCEPT = '.opus,.ogg,.oga,.m4a,.mp3,.aac,.wav,.amr,.weba,.flac,audio/*';

/** True for a file that should open as a single voice message instead of a chat export. */
export function isAudioFile(f: { name: string; type: string }) {
  if (/\.(zip|txt)$/i.test(f.name)) return false;
  return f.type.startsWith('audio/') || AUDIO_EXT.test(f.name);
}

const CACHE = 'fio-share';
const KEY = 'shared-file';

/** Registers the service worker that receives files from the Android share sheet (see public/sw.js). */
export function registerShareTarget() {
  if (!('serviceWorker' in navigator) || location.protocol === 'file:') return;
  navigator.serviceWorker.register('./sw.js').catch(() => { /* sharing just won't be offered */ });
}

/** If the page was opened by the share sheet, returns the shared file once, then forgets it. */
export async function takeSharedFile(): Promise<File | null> {
  const url = new URL(location.href);
  if (!url.searchParams.has('shared')) return null;
  url.searchParams.delete('shared');
  history.replaceState(null, '', url.pathname + url.search + url.hash);
  if (!('caches' in window)) return null;
  const cache = await caches.open(CACHE);
  const res = await cache.match(KEY);
  if (!res) return null;
  await cache.delete(KEY);
  const blob = await res.blob();
  const name = decodeURIComponent(res.headers.get('x-file-name') || 'audio.opus');
  return new File([blob], name, { type: blob.type || 'audio/ogg' });
}

/** Copies text to the clipboard, with a fallback for browsers that block the async API. */
export async function copyText(s: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(s);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = s;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch { /* ignore */ }
    ta.remove();
    return ok;
  }
}
