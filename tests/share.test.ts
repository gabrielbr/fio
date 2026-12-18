import { describe, it, expect } from 'vitest';
import { isAudioFile } from '../src/share';

describe('isAudioFile', () => {
  it('treats WhatsApp voice notes and common audio as single-audio files', () => {
    expect(isAudioFile({ name: 'PTT-20260101-WA0001.opus', type: '' })).toBe(true);
    expect(isAudioFile({ name: 'AUD-20260101-WA0002.m4a', type: 'audio/mp4' })).toBe(true);
    expect(isAudioFile({ name: 'shared', type: 'audio/ogg' })).toBe(true);
  });
  it('keeps chat exports on the chat path', () => {
    expect(isAudioFile({ name: 'WhatsApp Chat with Ana.zip', type: 'application/zip' })).toBe(false);
    expect(isAudioFile({ name: '_chat.txt', type: 'text/plain' })).toBe(false);
    expect(isAudioFile({ name: 'photo.jpg', type: 'image/jpeg' })).toBe(false);
  });
});
