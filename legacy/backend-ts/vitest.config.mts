import { defineConfig } from 'vitest/config';

// Unit tests sit beside the code. Use-case tests are in test/ and are named after use-case IDs.
export default defineConfig({
  test: {
    environment: 'node',
    include: process.env.BALTO_TESTS === 'uc' ? ['test/**/*.test.ts'] : ['src/**/*.test.ts'],
    fileParallelism: process.env.BALTO_TESTS !== 'uc',
  },
});
