import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { diagnosisHandler } from './server/diagnose';

export default defineConfig({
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
