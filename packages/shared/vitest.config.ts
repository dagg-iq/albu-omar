import { defineConfig } from 'vitest/config';

// الاختبارات العشوائية الكبيرة (آلاف الحالات) أبطأ على أجهزة GitHub من الجهاز المحلي
export default defineConfig({ test: { testTimeout: 30_000 } });
