import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // The fleet's CI budget (hadoku_site#774): a claw stalled under load runs a
    // 150 ms test past 5 s, so CI waits 30 s; locally the defaults still catch a hang.
    testTimeout: process.env.CI ? 30_000 : 5_000,
    hookTimeout: process.env.CI ? 30_000 : 10_000,
    globals: true,
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    // The JSON report is what CI's report-tests step posts to the fleet test
    // store; `default` keeps the console output.
    reporters: ['default', 'json'],
    outputFile: { json: 'reports/vitest.json' },
    coverage: {
      provider: 'v8',
      reporter: ['text', 'json', 'html'],
      include: ['src/**/*.ts'],
      exclude: ['tests/**/*.ts'],
    },
  },
});
