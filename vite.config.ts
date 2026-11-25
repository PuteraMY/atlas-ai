import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { diagnosisHandler } from './server/diagnose';
import { configuredInferenceDeadline, configuredLocalProvider } from './server/local-provider';

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'atlas-diagnosis',
      configureServer(server) { server.middlewares.use(diagnosisHandler(configuredLocalProvider(), configuredInferenceDeadline())); },
      configurePreviewServer(server) { server.middlewares.use(diagnosisHandler(configuredLocalProvider(), configuredInferenceDeadline())); },
    },
  ],
  test: { environment: 'node', include: ['src/**/*.test.ts', 'evaluation/**/*.test.ts'] },
});
