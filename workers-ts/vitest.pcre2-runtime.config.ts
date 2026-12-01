import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

// Deliberately separate from the application/finance runtime fixture. This
// proves only static Wasm loading and byte operations in the Workers runtime.
export default defineConfig({
  plugins: [cloudflareTest({ wrangler: { configPath: './wrangler.pcre2-test.toml' } })],
  test: { include: ['migration-test/runtime/*.test.ts'], maxWorkers: 1, fileParallelism: false },
});
