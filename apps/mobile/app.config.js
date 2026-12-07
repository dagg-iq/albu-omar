// إعدادات ديناميكية فوق app.json:
// - نربط Firebase (الإشعارات) فقط إذا وُجد ملفه (يُكتب أثناء البناء من سر GOOGLE_SERVICES_JSON).
// - رقم النسخة = رقم بناء APK في GitHub (APK_BUILD)، والتطبيق يقارنه بآخر نسخة على الموقع ليعرض «تحديث متاح».
// - رابط التحديثات الصغيرة (OTA) يُضبط من UPDATES_URL حين يُجهَّز الخادم (المرحلة ٦).
const fs = require('fs');
const path = require('path');

module.exports = ({ config }) => {
  const build = Number(process.env.APK_BUILD) || 0;
  config.extra = { ...config.extra, buildNumber: build };
  if (build) {
    config.version = `1.0.${build}`;
    config.android = { ...config.android, versionCode: build };
  }
  if (fs.existsSync(path.join(__dirname, 'google-services.json'))) {
    config.android = { ...config.android, googleServicesFile: './google-services.json' };
  }
  if (process.env.UPDATES_URL) {
    config.updates = { ...config.updates, url: process.env.UPDATES_URL };
  } else {
    config.updates = { ...config.updates, enabled: false };
  }
  // نسخة الويب تحت مسار فرعي من الموقع (مثل /app) — يضبطه scripts/build-hosting.sh
  if (process.env.EXPO_PUBLIC_WEB_BASE) {
    config.experiments = { ...config.experiments, baseUrl: process.env.EXPO_PUBLIC_WEB_BASE.replace(/\/+$/, '') };
  }
  return config;
};
