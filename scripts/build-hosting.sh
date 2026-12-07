#!/usr/bin/env bash
# يجمع موقع التنزيل + لوحة التحكم في مجلد hosting/ لنشره على Firebase Hosting
#   <الموقع>/         ← صفحة التنزيل (apps/site)
#   <الموقع>/admin/   ← لوحة التحكم (apps/admin)
#   <الموقع>/app/     ← نسخة الويب من التطبيق (للآيفون: Safari ← «إضافة إلى الشاشة الرئيسية»)
#                      تُبنى فقط إذا ضُبط EXPO_PUBLIC_SUPABASE_URL (بدونه تكون بيانات تجريبية)، أو WEB_APP=on للتجربة.
#                      IPHONE_APP=on ← تظهر في صفحة التنزيل كـ«متاحة» لأصحاب الآيفون.
# متغيرات اختيارية تتقدّم على apps/site/download.json: DOWNLOAD_URL و DOWNLOAD_VERSION و DOWNLOAD_SIZE_MB
set -euo pipefail
cd "$(dirname "$0")/.."
rm -rf hosting
mkdir -p hosting
cp -r apps/site/. hosting/
rm -f hosting/README.md
# كل نشر يجبر المتصفح على أخذ ملفات الموقع الجديدة
V=$(git rev-parse --short HEAD 2>/dev/null || date +%s)
sed -i "s#href=\"style.css\"#href=\"style.css?v=$V\"#; s#src=\"main.js\"#src=\"main.js?v=$V\"#" hosting/index.html
ADMIN_BASE=/admin/ npm run build -w @albuomar/admin >/dev/null
cp -r apps/admin/dist hosting/admin
if [ -n "${EXPO_PUBLIC_SUPABASE_URL:-}" ] || [ "${WEB_APP:-}" = on ]; then
  WEB_OUT="$PWD/hosting/app"
  (cd apps/mobile && EXPO_PUBLIC_WEB_BASE=/app npx expo export -p web --output-dir "$WEB_OUT" >/dev/null)
  # ملفات public مكتوبة بمسارات من الجذر ← نضيف /app
  sed -i 's#href="/manifest.webmanifest"#href="/app/manifest.webmanifest"#; s#href="/apple-touch-icon.png"#href="/app/apple-touch-icon.png"#' "$WEB_OUT/index.html"
  sed -i 's#"start_url": "/"#"start_url": "/app/"#; s#"scope": "/"#"scope": "/app/"#; s#"src": "/pwa-#"src": "/app/pwa-#g' "$WEB_OUT/manifest.webmanifest"
  if [ "${IPHONE_APP:-}" = on ]; then
    node -e '
const fs = require("fs"); const f = "hosting/site-config.json";
const c = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
if (!c.iosUrl) c.iosUrl = "/app/";
fs.writeFileSync(f, JSON.stringify(c, null, 2) + "\n");'
  fi
  echo "✓ نسخة الويب ← hosting/app"
fi
node -e '
const fs = require("fs");
const f = "hosting/download.json";
const d = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, "utf8")) : {};
if (process.env.DOWNLOAD_URL) { d.url = process.env.DOWNLOAD_URL; d.apkUrl = process.env.DOWNLOAD_URL; }
if (process.env.DOWNLOAD_VERSION) { d.version = process.env.DOWNLOAD_VERSION; d.versionCode = Number(process.env.DOWNLOAD_VERSION); }
if (process.env.DOWNLOAD_SIZE_MB) { d.size_mb = process.env.DOWNLOAD_SIZE_MB; d.sizeMB = Number(process.env.DOWNLOAD_SIZE_MB); }
d.date = new Date().toISOString();
fs.writeFileSync(f, JSON.stringify(d, null, 2));
console.log("download.json:", JSON.stringify(d));
'
echo "✓ hosting/ جاهز"
