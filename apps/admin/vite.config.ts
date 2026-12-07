import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// لوحة التحكم تُنشر لاحقاً تحت مسار مخفي من موقع التطبيق (ADMIN_BASE=/<المسار>/). محلياً: الجذر.
export default defineConfig({
  base: process.env.ADMIN_BASE ?? '/',
  plugins: [react()],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: { port: 5174 },
  preview: { port: 4174 },
  build: { chunkSizeWarningLimit: 900 },
});
