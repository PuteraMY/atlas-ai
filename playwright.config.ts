import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:4197';
export default defineConfig({
  testDir: './tests/browser',
  workers: 2,
  use: {
    baseURL,
    browserName: 'chromium',
    launchOptions: { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE },
    viewport: { width: 1440, height: 1000 },
  },
  webServer: {
    command: 'npm run build && npx --no-install vite preview --host 127.0.0.1 --port 4197 --strictPort',
    url: baseURL,
    reuseExistingServer: false,
  },
});
