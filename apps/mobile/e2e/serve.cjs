// خادم ثابت بسيط لمجلد تصدير الويب مع إعادة كل المسارات إلى index.html (تطبيق صفحة واحدة)
const http = require('http');
const fs = require('fs');
const path = require('path');
const root = path.resolve(process.argv[2] || 'dist');
const port = Number(process.argv[3] || 8091);
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon', '.otf': 'font/otf', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  let file = path.join(root, url);
  if (file.startsWith(root) && fs.existsSync(path.join(file, 'index.html'))) file = path.join(file, 'index.html');
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    // مثل Firebase: أقرب index.html في المسار (/app/chat/x ← /app/index.html)
    let dir = file.startsWith(root) ? path.dirname(file) : root;
    while (dir.startsWith(root) && dir !== root && !fs.existsSync(path.join(dir, 'index.html'))) dir = path.dirname(dir);
    file = path.join(dir.startsWith(root) ? dir : root, 'index.html');
  }
  res.writeHead(200, { 'Content-Type': types[path.extname(file)] || 'application/octet-stream' });
  fs.createReadStream(file).pipe(res);
}).listen(port, () => console.log(`serving ${root} on http://localhost:${port}`));
