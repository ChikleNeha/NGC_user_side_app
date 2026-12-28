import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    setupFiles: ['./tests/setup.ts'],
    include: [
      'tests/unit/**/*.test.{ts,tsx}',
      'tests/integration/**/*.test.{ts,tsx}',
      'tests/server/**/*.test.{ts,tsx}',
    ],
    restoreMocks: true,
    // jsdom setup, lazy route chunks and typed user interactions are slow on
    // loaded machines; parallel files (lazy route + sign-in + settings) need
    // more than the default.
    testTimeout: 30_000,
    hookTimeout: 30_000,
    env: {
      VITE_API_BASE_URL: 'http://localhost:8000',
      VITE_TTS_PROVIDER: 'dev',
      VITE_USE_MOCKS: 'false',
    },
  },
});
