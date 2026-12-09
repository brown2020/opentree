import { defineConfig } from 'vitest/config';
import path from 'path';

/** Security rules tests; they need the emulators, so run them with `npm run test:rules`. */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/rules/**/*.test.ts'],
    testTimeout: 30_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
