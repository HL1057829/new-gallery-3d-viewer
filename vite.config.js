import { defineConfig } from 'vite';
import { resolve } from 'node:path';
export default defineConfig({
  base: './',
  resolve: {
    alias: {
      os: resolve(__dirname, 'src/shims/os.js')
    }
  }
});
