import { defineConfig } from 'vitest/config';

export default defineConfig({
  build: { target: 'chrome120', chunkSizeWarningLimit: 1300, sourcemap: false, modulePreload: { polyfill: false } },
  server: { host: '127.0.0.1' },
  test: { environment: 'node', include: ['tests/unit/**/*.test.ts?(x)'], maxWorkers: 2 },
});
