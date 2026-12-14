// Decodes any audio WhatsApp produces into 16 kHz mono PCM for Whisper.
// Browsers decode most formats natively; Safari cannot decode Ogg/Opus, so we fall back to a WASM decoder.

const TARGET = 16000;

async function resample(buf: AudioBuffer): Promise<Float32Array> {
  const frames = Math.ceil(buf.duration * TARGET);
  const off = new OfflineAudioContext(1, Math.max(1, frames), TARGET);
  const src = off.createBufferSource();
  src.buffer = buf;
  src.connect(off.destination);
  src.start();
  return (await off.startRendering()).getChannelData(0);
}

async function decodeOpusFallback(bytes: Uint8Array): Promise<AudioBuffer> {
  const { OggOpusDecoder } = await import('ogg-opus-decoder');
  const dec = new OggOpusDecoder();
  await dec.ready;
  const { channelData, sampleRate } = await dec.decodeFile(bytes);
  dec.free();
  const ctx = new OfflineAudioContext(1, channelData[0].length || 1, sampleRate);
  const ab = ctx.createBuffer(channelData.length, channelData[0].length || 1, sampleRate);
  channelData.forEach((c, i) => ab.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return ab;
}

export async function decodeTo16k(bytes: Uint8Array): Promise<Float32Array> {
  const ctx = new OfflineAudioContext(1, 1, 44100);
  let buf: AudioBuffer;
  try {
    buf = await ctx.decodeAudioData(bytes.slice().buffer);
  } catch {
    buf = await decodeOpusFallback(bytes);
  }
  return resample(buf);
}

/** Encodes PCM as a WAV file. Used to play Ogg/Opus voice notes in browsers that cannot (Safari). */
export function wavBlob(pcm: Float32Array, rate = TARGET): Blob {
  const b = new ArrayBuffer(44 + pcm.length * 2), v = new DataView(b);
  const w = (o: number, s: string) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  w(0, 'RIFF'); v.setUint32(4, 36 + pcm.length * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
  v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, pcm.length * 2, true);
  for (let i = 0; i < pcm.length; i++) v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, pcm[i])) * 0x7fff, true);
  return new Blob([b], { type: 'audio/wav' });
}
