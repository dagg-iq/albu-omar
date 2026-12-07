/* البو عمر — عامل الخدمة لنسخة الويب (الآيفون والمتصفح):
 * ١) الإشعارات الفورية (Web Push): عرضها، والضغط عليها يفتح الصفحة المكتوبة فيها.
 * ٢) فتح التطبيق بلا إنترنت: ملفات البناء (أسماؤها ثابتة لكل نسخة) تُحفظ، والصفحة تُجلب من الشبكة أولاً.
 */
const CACHE = 'albuomar-v1';
const SCOPE = self.registration.scope; // مثل https://site/app/
const INDEX = SCOPE + 'index.html';

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.add(INDEX)).catch(() => {}).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('albuomar-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || !req.url.startsWith(SCOPE)) return;
  if (req.mode === 'navigate') {
    e.respondWith(
      fetch(req)
        .then((res) => {
          if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(INDEX, copy)); }
          return res;
        })
        .catch(() => caches.match(INDEX).then((r) => r || Response.error())),
    );
    return;
  }
  if (url.pathname.includes('/_expo/static/') || url.pathname.includes('/assets/')) {
    e.respondWith(
      caches.match(req).then((hit) => hit || fetch(req).then((res) => {
        if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
        return res;
      })),
    );
  }
});

/** "/chat/abc" ← رابط كامل داخل نطاق التطبيق */
function target(path) {
  const p = typeof path === 'string' && path.startsWith('/') ? path.slice(1) : '';
  return new URL(p, SCOPE).href;
}

self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (_) { d = { body: e.data ? e.data.text() : '' }; }
  const url = d.data && typeof d.data.url === 'string' ? d.data.url : '/';
  e.waitUntil(self.registration.showNotification(d.title || 'البو عمر', {
    body: d.body || '',
    tag: d.tag || undefined,
    renotify: !!d.tag,
    dir: 'rtl',
    lang: 'ar',
    icon: SCOPE + 'pwa-192.png',
    badge: SCOPE + 'pwa-192.png',
    data: { url },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      const open = list.find((c) => c.url.startsWith(SCOPE));
      if (open) {
        open.postMessage({ type: 'albuomar:open', url });
        return open.focus();
      }
      return self.clients.openWindow(target(url));
    }),
  );
});
