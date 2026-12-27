import { defineConfig } from '@playwright/test';

// These tests drive the real window (the built exe) over WebView2's debugging port, one window at a time.
export default defineConfig({
  testDir: 'tests/e2e',
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 6_000 },
  reporter: [['list']],
  outputDir: 'test-results',
});
