import { defineConfig } from 'vite';

export default defineConfig({
  server: {
    port: 3000,
    open: false
  },
  optimizeDeps: {
    exclude: ['@dimforge/rapier3d-compat']
  }
});
