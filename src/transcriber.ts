import { decodeTo16k } from './audio';

export interface Transcript {
  status: 'queued' | 'decoding' | 'running' | 'done' | 'error';
  text?: string;
  model?: string;
  error?: string;
  reviewed?: boolean; // a person listened and corrected/confirmed it
}

export const MODELS = [
  { id: 'onnx-community/whisper-base', size: '~80 MB', key: 'fast' },
  { id: 'onnx-community/whisper-small', size: '~250 MB', key: 'balanced' },
  { id: 'onnx-community/whisper-large-v3-turbo', size: '~800 MB', key: 'accurate' },
] as const;

type Listener = (id: number, t: Transcript) => void;
type Status = { downloading?: { loaded: number; total: number }; ready?: { model: string; device: string } };

export class Transcriber {
  private worker: Worker | null = null;
  private pending = new Map<number, string>();
  private dl = new Map<string, { loaded: number; total: number }>();
  status: Status = {};
  constructor(private onUpdate: Listener, private onStatus: (s: Status) => void) {}

  private ensure() {
    if (this.worker) return this.worker;
    this.worker = new Worker(new URL('./whisper.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'download') {
        this.dl.set(m.file, { loaded: m.loaded, total: m.total });
        let loaded = 0, total = 0;
        this.dl.forEach(v => { loaded += v.loaded; total += v.total; });
        this.status = { ...this.status, downloading: { loaded, total } };
        this.onStatus(this.status);
      } else if (m.type === 'ready') {
        this.status = { ready: { model: m.model, device: m.device } };
        this.dl.clear();
        this.onStatus(this.status);
      } else if (m.type === 'started') this.onUpdate(m.id, { status: 'running', model: this.pending.get(m.id) });
      else if (m.type === 'done') { this.onUpdate(m.id, { status: 'done', text: m.text, model: this.pending.get(m.id) }); this.pending.delete(m.id); }
      else if (m.type === 'error') { this.onUpdate(m.id, { status: 'error', error: m.error }); this.pending.delete(m.id); }
    };
    return this.worker;
  }

  /** Stops the worker and frees the model. A later transcribe() starts a fresh worker. */
  dispose() {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
    this.dl.clear();
  }

  async transcribe(id: number, bytes: Uint8Array, model: string, language: string | null) {
    if (this.pending.has(id)) return;
    this.pending.set(id, model);
    this.onUpdate(id, { status: 'decoding' });
    let audio: Float32Array;
    try { audio = await decodeTo16k(bytes); }
    catch (err) { this.pending.delete(id); this.onUpdate(id, { status: 'error', error: 'decode' }); return; }
    this.onUpdate(id, { status: 'queued', model });
    this.ensure().postMessage({ type: 'transcribe', id, audio, model, language }, [audio.buffer]);
  }
}
