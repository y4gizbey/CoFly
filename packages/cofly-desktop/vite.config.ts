import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  plugins: [react()],
  build: { outDir: 'app/ui', emptyOutDir: true, target: 'chrome140', assetsInlineLimit: 0 },
});
