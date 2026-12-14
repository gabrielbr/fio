/// <reference lib="webworker" />
// Runs Whisper inside the browser (transformers.js / ONNX Runtime Web).
// Only the model weights are downloaded (once, then cached by the browser). Audio never leaves the device.
import { pipeline, env } from '@huggingface/transformers';

env.allowLocalModels = false;

type In =
  | { type: 'transcribe'; id: number; audio: Float32Array; model: string; language: string | null };

let current: { model: string; device: string; asr: any } | null = null;

async function getAsr(model: string) {
  if (current?.model === model) return current;
  const hasGpu = !!(self as any).navigator?.gpu && !!(await (self as any).navigator.gpu.requestAdapter?.().catch(() => null));
  const device = hasGpu ? 'webgpu' : 'wasm';
  const dtype = hasGpu ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8';
  const asr = await pipeline('automatic-speech-recognition', model, {
    device: device as any,
    dtype: dtype as any,
    progress_callback: (p: any) => {
      if (p.status === 'progress') postMessage({ type: 'download', file: p.file, loaded: p.loaded, total: p.total });
    },
  });
  current = { model, device, asr };
  postMessage({ type: 'ready', model, device });
  return current;
}

let queue = Promise.resolve();
self.onmessage = (e: MessageEvent<In>) => {
  const msg = e.data;
  queue = queue.then(async () => {
    try {
      const { asr } = await getAsr(msg.model);
      postMessage({ type: 'started', id: msg.id });
      const out = await asr(msg.audio, {
        language: msg.language || undefined,
        task: 'transcribe',
        chunk_length_s: 30,
        stride_length_s: 5,
      });
      const text = (Array.isArray(out) ? out[0].text : out.text).trim();
      postMessage({ type: 'done', id: msg.id, text });
    } catch (err) {
      postMessage({ type: 'error', id: msg.id, error: String((err as Error)?.message || err) });
    }
  });
};
