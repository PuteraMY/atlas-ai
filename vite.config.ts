import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { diagnosisHandler } from './server/diagnose';
import { configuredLocalProvider } from './server/local-provider';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'atlas-diagnosis',
      configureServer(server) { server.middlewares.use(diagnosisHandler(configuredLocalProvider())); },
      configurePreviewServer(server) { server.middlewares.use(diagnosisHandler(configuredLocalProvider())); },
    },
  ],
  test: { environment: 'node', include: ['src/**/*.test.ts', 'evaluation/**/*.test.ts'] },
});
