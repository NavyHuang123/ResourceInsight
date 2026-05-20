import { defineConfig } from 'vitest/config';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  test: {
    globals: true,
    environment: 'jsdom',
    include: ['src/**/*.test.js'],
    exclude: ['node_modules', 'dist'],
    coverage: {
      provider: 'v8',
      include: ['src/**/*.js', 'src/**/*.vue'],
      exclude: ['src/**/*.test.js', 'src/main.js', 'src/data/**'],
      reporter: ['text', 'html', 'json-summary'],
      thresholds: {
        lines: 60,
        statements: 60,
        functions: 60,
        branches: 50
      }
    }
  }
});
