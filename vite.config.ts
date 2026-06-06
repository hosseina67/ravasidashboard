import { defineConfig } from 'vite';

export default defineConfig({
  base: './', // بسیار مهم برای کارکرد آفلاین در ویندوز
  server: {
    port: 3000,
    strictPort: true,
    open: true,
    host: '127.0.0.1',
    proxy: {
      '/sms-proxy': {
        target: 'https://bulk.hypersmsc.ir',
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/sms-proxy/, ''),
        secure: false
      }
    }
  },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsDir: 'assets',
    sourcemap: false,
    rollupOptions: {
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes(`"use client"`)) {
          return;
        }
        warn(warning);
      }
    }
  }
});