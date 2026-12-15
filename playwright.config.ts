import { defineConfig, devices } from '@playwright/test'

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
  webServer: {
    command:
      'npm run dev -- --host 127.0.0.1 --port 5187 --strictPort --bypass-lock',
    env: {
      VITE_USE_MOCKS: 'true',
      VITE_API_BASE_URL: '/api/v1',
      VITE_MOCK_SCENARIO: '',
    },
    url: 'http://127.0.0.1:5187',
  },
})
