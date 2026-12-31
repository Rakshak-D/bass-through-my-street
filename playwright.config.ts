import { defineConfig } from '@playwright/test';

/** Two pages under test: the finished build for the journey, and the source for the wave engine on its own. */
/** Set SITE to run the journey against a page that is already up, such as the live one. */
const site = process.env.SITE;
const software = !!process.env.CI || !!process.env.SOFTWARE_GL;
export default defineConfig({
  testDir: 'e2e',
  // Without a graphics card one plan can take minutes, so the same checks get more time there.
  timeout: software ? 900_000 : 60_000,
  expect: { timeout: software ? 400_000 : 30_000 },
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  // Several plans in one test take too long where there is no graphics card. These run on a real computer.
  grepInvert: software ? /@heavy/ : undefined,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    trace: 'retain-on-failure',
    // Without a graphics card every pixel is paint-by-hand, so paint fewer.
    ...(software && { viewport: { width: 380, height: 560 } }),
    launchOptions: { args: ['--autoplay-policy=no-user-gesture-required', ...(software ? ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : process.platform === 'win32' ? ['--use-angle=d3d11'] : [])] },
  },
  projects: [
    { name: 'waves', testMatch: 'waves.spec.ts', use: { baseURL: 'http://127.0.0.1:5199' } },
    { name: 'journey', testMatch: ['journey.spec.ts', 'search.spec.ts', 'sound.spec.ts', 'street.spec.ts'], use: { baseURL: site ?? 'http://127.0.0.1:5297' } },
  ],
  webServer: [
    { command: 'npx vite --port 5199 --strictPort --host 127.0.0.1', url: 'http://127.0.0.1:5199/tiles/index.json', reuseExistingServer: !process.env.CI },
    ...(site ? [] : [{ command: 'npx vite preview --port 5297 --strictPort --host 127.0.0.1', url: 'http://127.0.0.1:5297' }]),
  ],
});
