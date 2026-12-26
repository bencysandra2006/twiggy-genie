import { defineConfig } from 'vitest/config';
export default defineConfig({
  test: { env: { PGLITE_DIR: 'memory://', DATABASE_URL: '', TWIGGY_FAKE_NOW: '2026-12-26T07:00:00Z', NODE_ENV: 'test' }, testTimeout: 60000, hookTimeout: 60000 },
  resolve: { alias: { '@': new URL('.', import.meta.url).pathname } },
});
