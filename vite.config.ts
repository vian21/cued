import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { serviceWorker } from './scripts/serviceWorkerPlugin';

export default defineConfig({
  plugins: [react(), serviceWorker()],
  test: {
    include: ['src/**/*.test.ts'],
  },
});
