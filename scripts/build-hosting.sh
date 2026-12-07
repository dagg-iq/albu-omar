#!/usr/bin/env bash
# يجمع موقع التنزيل + لوحة التحكم في مجلد hosting/ لنشره على Firebase Hosting
#   <الموقع>/         ← صفحة التنزيل (apps/site)
#   <الموقع>/admin/   ← لوحة التحكم (apps/admin)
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
