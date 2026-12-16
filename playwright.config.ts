import { defineConfig, devices } from '@playwright/test'

const preview = process.env.E2E_PREVIEW === 'true'
const django = preview || process.env.E2E_DJANGO === 'true'
const api = 'http://127.0.0.1:8197'
export default defineConfig({
  fullyParallel: true,
  testDir: './e2e',
  timeout: 45000,
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://127.0.0.1:5187',
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
      args: ['--enable-unsafe-swiftshader'],
    },
    screenshot: 'only-on-failure',
  },
  webServer: [
    ...(django
      ? [
          {
            command:
              'backend/.venv/bin/python backend/manage.py runserver 127.0.0.1:8197 --noreload',
            url: api + '/api/v1/health/',
            env: {
              DJANGO_SETTINGS_MODULE: 'config.settings.development',
              DJANGO_CORS_ALLOWED_ORIGINS: 'http://127.0.0.1:5187',
              HAULCAST_GEOCODING_PROVIDER: 'fixture',
              HAULCAST_ROUTING_PROVIDER: 'fixture',
              HAULCAST_WEATHER_PROVIDER: 'fixture',
              REDIS_URL: '',
            },
          },
        ]
      : []),
    {
      command: preview
        ? 'npm run build && npm run preview -- --host 127.0.0.1 --port 5187 --strictPort'
        : `npm run ${django ? 'dev:api' : 'dev'} -- --host 127.0.0.1 --port 5187 --strictPort --bypass-lock`,
      env: {
        ...(django
          ? { VITE_USE_MOCKS: 'false', VITE_API_BASE_URL: api + '/api/v1' }
          : {}),
        VITE_MOCK_SCENARIO: '',
      },
      url: 'http://127.0.0.1:5187',
    },
  ],
})
