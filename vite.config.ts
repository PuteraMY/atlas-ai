import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { diagnosisHandler } from './server/diagnose';

export default defineConfig({
  build: {
    rollupOptions: {
      output: { footer: '/*!\n' + readFileSync(new URL('./public/THIRD-PARTY-NOTICES.txt', import.meta.url), 'utf8') + '\n*/' },
    },
  },
  plugins: [
    react(),
    {
      name: 'atlas-diagnosis',
      configureServer(server) { server.middlewares.use(diagnosisHandler()); },
      configurePreviewServer(server) { server.middlewares.use(diagnosisHandler()); },
    },
  ],
  test: { environment: 'node', include: ['src/**/*.test.ts', 'server/**/*.test.ts', 'evaluation/**/*.test.ts'] },
});
