import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['package/*/test/**/*.test.ts', '.githooks/**/*.test.ts', 'scripts/**/*.test.ts'],
  },
});
