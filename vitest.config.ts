import { defineConfig } from 'vitest/config';
import { fileURLToPath } from 'node:url';
export default defineConfig({
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  test: { environment: 'node', testTimeout: 60000, hookTimeout: 60000, env: { SESSION_SECRET: 'x'.repeat(48) } },
});
