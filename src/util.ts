import { fold } from './parser';

/** Splits text into [plain, match, plain, ...] for an accent-insensitive search term. */
export function hlParts(text: string, term: string): { s: string; hit: boolean }[] {
  if (!term) return [{ s: text, hit: false }];
  // Fold char by char so indices in the folded string map back to the original.
  let folded = '';
  const map: number[] = [];
  for (let i = 0; i < text.length; i++) {
    const f = fold(text[i]);
    for (let k = 0; k < f.length; k++) { folded += f[k]; map.push(i); }
  }
  const out: { s: string; hit: boolean }[] = [];
  let last = 0, from = 0, j: number;
  while ((j = folded.indexOf(term, from)) >= 0) {
    const a = map[j], b = map[j + term.length - 1] + 1;
    if (a > last) out.push({ s: text.slice(last, a), hit: false });
    out.push({ s: text.slice(a, b), hit: true });
    last = b; from = j + term.length;
  }
  if (last < text.length) out.push({ s: text.slice(last), hit: false });
  return out;
}

const HUES = ['#1F5C7A', '#7A3E1F', '#3E6B2A', '#6A2F6B', '#8A5A00', '#2F4F8A', '#7A2440', '#2D6B66'];
export function senderColor(name: string | null, all: string[]) {
  if (!name) return '#56666A';
  const i = all.indexOf(name);
  return HUES[(i < 0 ? 0 : i) % HUES.length];
}

export const fmtDay = (d: string, lang: string) =>
  new Date(d + 'T12:00').toLocaleDateString(lang === 'pt' ? 'pt-BR' : 'en', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });

export function download(blob: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
}
