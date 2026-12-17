import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  // Relative asset URLs let the same build work at a user site root or a
  // GitHub Pages project path such as https://user.github.io/silicon-studio/.
  base: './',
  plugins: [react()],
  server: { port: 5173, strictPort: false },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts']
  }
});
