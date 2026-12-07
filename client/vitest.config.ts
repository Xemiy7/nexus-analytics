import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  // Node's fetch cannot resolve relative URLs, so tests use an absolute API base (intercepted by MSW).
  define: { 'import.meta.env.VITE_API_URL': JSON.stringify('http://localhost:3000/api/v1') },
  test: {
    environment: 'jsdom',
    include: ['tests/**/*.test.{ts,tsx}'],
    setupFiles: ['tests/setup.ts'],
    css: false,
  },
});
