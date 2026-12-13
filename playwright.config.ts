import {defineConfig, devices} from '@playwright/test';

// Сквозной тест основного сценария (урок 6 → задание 29).
// По умолчанию: production-сборка приложения + заглушка Supabase (e2e/mock-supabase.mjs).
// Живая база не трогается. Запуск: npm run test:e2e
const PORT = 3100;
const SUPABASE = 'http://localhost:54321';

export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  retries: 0,
  workers: 1,
  reporter: [['list'], ['html', {outputFolder: 'e2e/report', open: 'never'}]],
  outputDir: 'e2e/test-results',
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'ru-RU',
    trace: 'off',
    screenshot: 'only-on-failure',
    ...devices['Desktop Chrome'],
  },
  webServer: [
    {command: 'node e2e/mock-supabase.mjs', url: `${SUPABASE}/auth/v1/health`, reuseExistingServer: false},
    {
      command: `next build && next start -p ${PORT}`,
      url: `http://localhost:${PORT}/api/health`,
      timeout: 300_000,
      reuseExistingServer: false,
      env: {NEXT_PUBLIC_SUPABASE_URL: SUPABASE, NEXT_PUBLIC_SUPABASE_ANON_KEY: 'e2e-anon'},
    },
  ],
});
