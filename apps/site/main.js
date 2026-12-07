// موقع البو عمر: زر التحميل يقرأ download.json (يكتبه سير عمل البناء مع كل نسخة)،
// وبيانات التواصل ونسخة الآيفون من site-config.json. لا مكتبات ولا تتبع.
(function () {
  'use strict';

  var DIGITS = '٠١٢٣٤٥٦٧٨٩';
  // أرقام مشرقية، والنقطة العشرية «٫»
  function ar(s) {
    return String(s).replace(/[0-9]/g, function (d) { return DIGITS[d]; }).replace(/\./g, '٫');
  }

  function getJSON(path) {
    // كاسر للذاكرة المؤقتة: لا يُعرض رقم نسخة قديم
    return fetch(path + '?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) { return r.ok ? r.json() : null; })
      .catch(function () { return null; });
  }

  // نقبل روابط http/https فقط (أو مساراً نسبياً داخل الموقع)
  function safeUrl(u) {
    if (!u || typeof u !== 'string') return '';
    try {
      var url = new URL(u.trim(), location.href);
      return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : '';
    } catch (e) {
      return '';
    }
  }

  function sizeText(mb) {
    var n = Number(mb);
    if (!n || n <= 0) return '';
    return ar(n >= 10 ? Math.round(n) : Math.round(n * 10) / 10) + ' ميغا';
  }

  function androidText(v) {
    if (!v) return '';
    return 'أندرويد ' + ar(String(v).replace(/\.0+$/, '')) + ' فأحدث';
  }

  // ---------------------------------------------------------------- التحميل لأندرويد
  // الحقول (متوافقة مع apps/mobile/src/lib/updater.ts): url, version (رقم البناء), size_mb
  // وحقول إضافية: versionName (معلوماتي، لا يُعرض)، minAndroid، notes. نقبل apkUrl/sizeMB أيضاً احتياطاً.
  function applyDownload(d) {
    var buttons = document.querySelectorAll('[data-download]');
    var meta = document.querySelector('[data-download-meta]');
    var url = d ? safeUrl(d.url || d.apkUrl) : '';

    if (!url) {
      buttons.forEach(function (b) {
        b.removeAttribute('href');
        b.setAttribute('aria-disabled', 'true');
        b.classList.add('is-soon');
        var label = b.querySelector('[data-download-label]');
        if (label) label.textContent = 'قريباً';
      });
      if (meta) meta.textContent = 'رابط التحميل يُفتح هنا قريباً، إن شاء الله.';
      return;
    }

    buttons.forEach(function (b) {
      b.href = url;
      b.removeAttribute('aria-disabled');
      b.removeAttribute('role');
      b.classList.remove('is-soon');
      b.setAttribute('download', 'albuomar.apk');
      var label = b.querySelector('[data-download-label]');
      if (label) label.textContent = 'تحميل التطبيق لأندرويد';
    });

    if (meta) {
      // نعرض رقم البناء («الإصدار ١٢») لا «1.0.12»: الصفر المشرقي «٠» نقطة فيختلط بالنقاط الفاصلة
      var parts = [];
      var build = String(d.version || '').trim();
      if (/^[0-9]+$/.test(build) && build !== '0') parts.push('الإصدار ' + ar(build));
      var size = sizeText(d.size_mb != null ? d.size_mb : d.sizeMB);
      if (size) parts.push(size);
      var android = androidText(d.minAndroid);
      if (android) parts.push(android);
      meta.textContent = parts.length ? parts.join('  •  ') : 'ملف APK لهواتف أندرويد';
    }

    var notesBox = document.querySelector('[data-download-notes]');
    var notes = Array.isArray(d.notes) ? d.notes.filter(function (n) { return typeof n === 'string' && n.trim(); }) : [];
    if (notesBox && notes.length) {
      var ul = notesBox.querySelector('ul');
      notes.slice(0, 8).forEach(function (n) {
        var li = document.createElement('li');
        li.textContent = n;
        ul.appendChild(li);
      });
      notesBox.hidden = false;
    }
  }

  // ---------------------------------------------------------------- إعدادات الموقع
  // site-config.json: { "contact": { "whatsapp": "9647XXXXXXXXX", "label": "" }, "iosUrl": "" }
  function applyConfig(c) {
    c = c || {};
    var contact = c.contact || {};
    var phone = String(contact.whatsapp || '').replace(/[^0-9]/g, '');
    var link = document.querySelector('[data-contact]');
    if (link && phone.length >= 8) {
      link.href = 'https://wa.me/' + phone;
      var label = link.querySelector('[data-contact-label]');
      if (label) label.textContent = contact.label || 'راسلني على واتساب';
      link.hidden = false;
    }

    var iosUrl = safeUrl(c.iosUrl);
    if (iosUrl) {
      var badge = document.querySelector('[data-ios-badge]');
      if (badge) { badge.textContent = 'متاحة'; badge.classList.add('is-ready'); }
      var status = document.querySelector('[data-ios-status]');
      if (status) status.textContent = 'متاحة الآن: افتح الرابط في Safari واتبع الخطوات.';
      var cta = document.querySelector('[data-ios-cta]');
      var a = document.querySelector('[data-ios-link]');
      if (cta && a) { a.href = iosUrl; cta.hidden = false; }
    }
  }

  // من يفتح الموقع من آيفون: ننبهه أن الملف لأندرويد
  var ua = navigator.userAgent || '';
  var isIOS = /iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
  if (isIOS) {
    var note = document.querySelector('[data-ios-note]');
    if (note) note.hidden = false;
  }

  document.querySelectorAll('[data-year]').forEach(function (e) { e.textContent = ar(new Date().getFullYear()); });

  // زر معطل: لا ينتقل لأي مكان
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('[data-download][aria-disabled="true"]');
    if (b) e.preventDefault();
  });

  getJSON('download.json').then(applyDownload);
  getJSON('site-config.json').then(applyConfig);
})();
