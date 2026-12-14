import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// base './' lets the build be hosted under any sub-path (GitHub Pages, a school intranet, etc.)
export default defineConfig({
  base: './',
  plugins: [react()],
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['@huggingface/transformers'] },
});
