# Haulcast frontend

React, TypeScript, and Vite frontend scaffold. The app intentionally has no product features yet.

## Commands

- `npm run dev` starts the local Vite server.
- `npm run lint` runs ESLint.
- `npm run typecheck` runs TypeScript checks.
- `npm run build` creates a production build.
- `npm run test:run` runs Vitest and React Testing Library tests.
- `npm run test:e2e` runs Playwright tests (install browsers with `npx playwright install`).
- `npm run format` formats files with Prettier.

Copy `.env.example` to `.env.local` to configure the Vite environment. Set `VITE_ENABLE_MOCKS=true` to start the MSW browser worker.

## Source layout

- `src/app`: application setup and providers
- `src/components`: shared UI, including shadcn/ui components
- `src/features`: feature modules
- `src/hooks`, `src/lib`, `src/services`, `src/stores`, `src/types`: shared application code
- `src/mocks`: MSW handlers and worker setup
- `src/test`: Vitest setup
- `e2e`: Playwright tests
