import path from 'node:path';
import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        // the tests import the package by name, as a consumer does
        alias: [{ find: /^@lemonadejs\/data-grid$/, replacement: path.resolve(__dirname, 'src/index.ts') }],
        // the development core: its warnings are part of what the tests check
        conditions: ['development'],
    },
    test: {
        environment: 'jsdom',
        include: ['test/**/*.test.ts'],
    },
});
