import { describe, it, expect } from 'vitest';
import { parseChat } from '../src/parser';

describe('parseChat', () => {
  it('parses Android pt-BR lines, attachments, deleted, edited and system messages', () => {
    const src = [
      '01/01/2026 21:56 - Rui: ‎VID-20260101-WA0001.mp4 (arquivo anexado)',
      '01/01/2026 21:57 - Marta: Oi',
      'segunda linha',
      '01/01/2026 21:57 - Rui: Mensagem apagada',
      '01/01/2026 22:10 - Marta: Tudo bem <Mensagem editada>',
      '01/01/2026 22:22 - ‎Rui mudou o nome do grupo de "Turma A" para "Turma B".',
      '01/01/2026 22:20 - Lia: <Mensagem de voz de reprodução única omitida>',
    ].join('\n');
    const { messages: m } = parseChat(src);
    expect(m).toHaveLength(6);
    expect(m[0]).toMatchObject({ kind: 'video', attachment: 'VID-20260101-WA0001.mp4', sender: 'Rui', date: '2026-01-01', time: '21:56', line: 1 });
    expect(m[1]).toMatchObject({ text: 'Oi\nsegunda linha', lineEnd: 3 });
    expect(m[2].kind).toBe('deleted');
    expect(m[3]).toMatchObject({ text: 'Tudo bem', edited: true });
    expect(m[4]).toMatchObject({ sender: null, kind: 'system' });
    expect(m[5].kind).toBe('omitted');
  });

  it('parses iOS English lines with 12h clock and m/d dates', () => {
    const src = [
      '[12/13/26, 9:05:01 PM] Ana: hi',
      '[12/13/26, 9:06:00 PM] Ana: ‎<attached: 00000012-AUDIO-2026-12-13-21-06-00.opus>',
    ].join('\n');
    const { messages: m, dateOrder } = parseChat(src);
    expect(dateOrder).toBe('mdy');
    expect(m[0]).toMatchObject({ time: '21:05', date: '2026-12-13', sender: 'Ana' });
    expect(m[1]).toMatchObject({ kind: 'audio', attachment: '00000012-AUDIO-2026-12-13-21-06-00.opus' });
  });
});

import { hlParts } from '../src/util';
describe('hlParts', () => {
  it('matches without accents and keeps the original text', () => {
    expect(hlParts('Antônio é bom', 'antonio')).toEqual([{ s: 'Antônio', hit: true }, { s: ' é bom', hit: false }]);
  });
});
