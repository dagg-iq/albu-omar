// اختبار دخان للتطبيق على الويب: يفتح كل شاشة بحسابات تجريبية ويلتقط صوراً ويفشل عند أي خطأ في الطرفية.
// الاستعمال: npx expo export -p web --output-dir dist && node e2e/serve.cjs dist 8091 & node e2e/smoke.cjs http://localhost:8091 out-dir
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const base = process.argv[2] || 'http://localhost:8091';
const out = process.argv[3] || 'e2e/shots';
const only = process.argv[4] || '';
fs.mkdirSync(out, { recursive: true });

const errors = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function newPage(browser, dark = false) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, colorScheme: dark ? 'dark' : 'light', locale: 'ar-IQ' });
  const page = await ctx.newPage();
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`${page.url()} :: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`${page.url()} :: ${e.message}`));
  return page;
}

async function shot(page, name) {
  await sleep(700);
  await page.screenshot({ path: path.join(out, `${name}.png`) });
  console.log('📸', name);
}

async function login(page, label) {
  await page.goto(`${base}/login`);
  await sleep(2600); // المقدمة
  await page.getByText(label, { exact: true }).first().click();
  await page.waitForURL((u) => !u.pathname.includes('login'), { timeout: 8000 });
  await sleep(800);
}

/** صورة هوية صناعية (وجه أمامي تقريبي) على طاولة داكنة، كأنها صورة هاتف */
async function makeCardPhoto(browser, name, file) {
  const [first, father, grand] = name.split(' ');
  const pg = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
  await pg.setContent(`<html><body style="margin:0;background:#3b2f27;display:flex;align-items:center;justify-content:center;height:1600px">
    <div style="width:1030px;height:650px;border-radius:36px;background:linear-gradient(135deg,#e9efe4,#d7e3d2);position:relative;font-family:sans-serif;direction:rtl;box-shadow:0 10px 40px #0008;transform:rotate(-5deg)">
      <div style="position:absolute;left:50px;top:150px;width:260px;height:330px;background:linear-gradient(#b9a58f,#6d5847);border-radius:10px"></div>
      <div style="position:absolute;right:60px;top:40px;font-size:40px;font-weight:bold;color:#1f3d2b">جمهورية العراق — البطاقة الوطنية</div>
      <div style="position:absolute;right:60px;top:170px;font-size:44px;line-height:84px;color:#111">
        <div>الاسم: ${first}</div><div>الأب: ${father}</div><div>الجد: ${grand}</div><div>اللقب: البو عمر</div>
      </div></div></body></html>`);
  await pg.screenshot({ path: file, type: 'jpeg', quality: 92 });
  await pg.close();
}

/** فيديو كاميرا مزيّف (y4m عمودي ٤٨٠×٦٤٠) فيه هوية داخل الإطار، لاختبار الالتقاط التلقائي */
async function makeCardVideo(browser, name, file) {
  const { execFileSync } = require('child_process');
  const [first, father, grand] = name.split(' ');
  const pg = await browser.newPage({ viewport: { width: 480, height: 640 } });
  // مركز الإطار الموجّه في هذا الفيديو عند عرض ٣٩٠×٨٤٤: (٢٤٠، ٢٨١)، عرضه ≈ ٢٥٤ — والبطاقة مائلة ٧° لاختبار تقويم الميل
  await pg.setContent(`<html><body style="margin:0;width:480px;height:640px;background:#3b2f27;position:relative;overflow:hidden">
    <div style="position:absolute;left:116px;top:203px;width:248px;height:156px;border-radius:9px;background:#e4ecdf;font-family:sans-serif;direction:rtl;transform:rotate(7deg)">
      <div style="position:absolute;left:12px;top:36px;width:62px;height:80px;background:#7a6350;border-radius:3px"></div>
      <div style="position:absolute;right:12px;top:8px;font-size:11px;font-weight:bold;color:#1f3d2b">جمهورية العراق — البطاقة الوطنية</div>
      <div style="position:absolute;right:12px;top:38px;font-size:13px;line-height:22px;color:#111"><div>الاسم: ${first}</div><div>الأب: ${father}</div><div>الجد: ${grand}</div><div>اللقب: البو عمر</div></div>
    </div></body></html>`);
  const png = file.replace(/\.y4m$/, '.png');
  await pg.screenshot({ path: png });
  await pg.close();
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-loop', '1', '-i', png, '-t', '3', '-r', '10', '-pix_fmt', 'yuv420p', file]);
}

const steps = {
  async voice() {
    // ميكروفون مزيّف من Chromium: تسجيل ثانيتين ← إرسال ← فقاعة صوتية ← تشغيل
    const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] });
    const p = await newPage(browser);
    await p.context().grantPermissions(['microphone']);
    await login(p, 'فرد');
    await p.goto(`${base}/chat/c_tribe`);
    await sleep(2800);
    await p.getByLabel('تسجيل رسالة صوتية').click();
    await p.getByText('جارٍ التسجيل…').waitFor({ timeout: 8000 });
    await sleep(2200);
    await p.screenshot({ path: path.join(out, '72-voice-recording.png') });
    await p.getByLabel('إرسال الرسالة الصوتية').click();
    const bubble = p.getByLabel('تشغيل الرسالة الصوتية').last();
    await bubble.waitFor({ timeout: 10000 });
    await bubble.click();
    await sleep(1200);
    await shot(p, '73-voice-sent');
    await browser.close();
  },
  async chatimage(browser) {
    // صورة في الدردشة: كاملة + معاينة ← الفقاعة تعرض المعاينة ← الضغط يفتح العارض بالكاملة ← الإغلاق
    const photo = path.join(out, 'chat-photo.jpg');
    await makeCardPhoto(browser, 'صورة للدردشة', photo);
    const p = await newPage(browser);
    await login(p, 'فرد');
    await p.goto(`${base}/chat/c_tribe`);
    await sleep(2600);
    const chooser = p.waitForEvent('filechooser', { timeout: 8000 });
    await p.getByLabel('إرسال صورة').click();
    await (await chooser).setFiles(photo);
    const img = p.getByLabel('فتح الصورة').last();
    await img.waitFor({ timeout: 15000 });
    await shot(p, '74-chat-image');
    await img.click();
    await p.getByLabel('إغلاق الصورة').waitFor({ timeout: 8000 });
    await sleep(600);
    await shot(p, '75-chat-image-viewer');
    await p.getByLabel('إغلاق', { exact: true }).click();
    await p.getByLabel('إغلاق الصورة').waitFor({ state: 'detached', timeout: 5000 });
  },
  async camera() {
    const name = 'جمال عبد قاسم';
    const video = path.resolve(out, 'card-video.y4m');
    const tmp = await chromium.launch();
    await makeCardVideo(tmp, name, video);
    await tmp.close();
    const browser = await chromium.launch({ args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-video-capture=${video}`] });
    const p = await newPage(browser);
    await p.context().grantPermissions(['camera']);
    await p.goto(`${base}/welcome`);
    await sleep(2800);
    await p.getByText('تسجيل جديد').click();
    await sleep(500);
    await p.getByPlaceholder('مثل: أحمد محمد عبد الله').fill(name);
    await p.getByText('التالي', { exact: true }).click();
    await p.getByText('ضع وجه الهوية داخل الإطار').or(p.getByText('ثبّت يدك… جارٍ الالتقاط')).first().waitFor({ timeout: 8000 });
    await p.screenshot({ path: path.join(out, '70-camera-live.png') });
    // الالتقاط التلقائي دون أي ضغط
    await p.getByText('هل الصورة واضحة؟').waitFor({ timeout: 25000 });
    await shot(p, '71-camera-auto-captured');
    await browser.close();
  },
  async register(browser) {
    const name = 'عدنان عبد قاسم';
    const photo = path.join(out, 'card-photo.jpg');
    await makeCardPhoto(browser, name, photo);
    const p = await newPage(browser);
    await p.goto(base);
    await sleep(2800);
    await p.getByText('تسجيل جديد').click();
    await sleep(600);
    await p.getByPlaceholder('مثل: أحمد محمد عبد الله').fill('عدنان عبد');
    await sleep(400);
    await shot(p, '60-reg-name-suggest');
    await p.getByText(name, { exact: true }).click();
    await p.getByText('التالي', { exact: true }).click();
    await sleep(1200);
    await shot(p, '61-reg-camera');
    const chooser = p.waitForEvent('filechooser', { timeout: 8000 });
    await p.getByText('اختر صورة الهوية من المعرض').or(p.getByLabel('اختيار من المعرض')).first().click();
    await (await chooser).setFiles(photo);
    await p.getByText('هل الصورة واضحة؟').waitFor({ timeout: 15000 });
    await shot(p, '62-reg-preview');
    await p.getByText('نعم، واضحة — تابع').click();
    await p.getByText('في الهوية', { exact: true }).waitFor({ timeout: 15000 });
    await shot(p, '63-reg-verify');
    await p.getByText('التالي: رقمك والرمز السري').click();
    await sleep(800);
    await p.getByPlaceholder('07XXXXXXXXX').fill('07719998877');
    await p.getByLabel('أدخل الرمز السري').first().fill('258147');
    await sleep(500);
    await p.getByLabel('أدخل الرمز السري').first().fill('258147');
    await sleep(300);
    await shot(p, '64-reg-credentials');
    await p.waitForURL((u) => !u.pathname.includes('credentials'), { timeout: 10000 });
    await sleep(1500);
    await shot(p, '65-reg-done');
  },
  async welcome(browser) {
    const p = await newPage(browser);
    await p.goto(base);
    await sleep(600);
    await shot(p, '00-intro');
    await sleep(2600);
    await shot(p, '01-welcome');
    await p.getByText('لدي حساب').click();
    await shot(p, '02-login');
  },
  async member(browser) {
    const p = await newPage(browser);
    await login(p, 'فرد');
    await shot(p, '10-home');
    for (const [tab, name] of [['المبالغ', '11-dues'], ['الدردشة', '12-chat'], ['الأخبار', '13-news'], ['المزيد', '14-more']]) {
      await p.getByRole('tab', { name: tab }).click();
      await shot(p, name);
    }
  },
  async staff(browser) {
    const p = await newPage(browser);
    await login(p, 'أمين الصندوق');
    await shot(p, '20-staff-home');
    await p.goto(`${base}/collect`);
    await sleep(2800);
    await p.getByPlaceholder('اكتب الاسم…').fill('سمير');
    await sleep(500);
    await shot(p, '21-collect-search');
    await p.getByText('سمير', { exact: false }).last().click();
    await sleep(900);
    await shot(p, '22-collect-member');
    await p.getByText('حفظ وإصدار الوصل').click();
    await sleep(1200);
    await shot(p, '23-receipt');
    await p.goto(`${base}/claims`);
    await sleep(2600);
    await shot(p, '24-claims');
    await p.goto(`${base}/fund`);
    await sleep(2600);
    await shot(p, '25-fund');
  },
  async pages(browser) {
    const p = await newPage(browser);
    await login(p, 'فرد');
    for (const [url, name] of [['/event/ev_3', '30-event'], ['/event/ev_4', '31-event-confidential'], ['/receipt/pay_1', '32-receipt-other'],
      ['/notifications', '33-notifications'], ['/chat/c_tribe', '34-chat'], ['/chat/c_ann', '35-chat-ann'], ['/tree', '36-tree'], ['/profile/23', '37-profile'],
      ['/directory', '38-directory'], ['/settings', '39-settings'], ['/about', '40-about'], ['/post/po_2', '41-post']]) {
      await p.goto(`${base}${url}`);
      await sleep(2600);
      await shot(p, name);
    }
    // إرسال رسالة
    await p.goto(`${base}/chat/c_tribe`);
    await sleep(2600);
    await p.getByPlaceholder('اكتب رسالة…').fill('رسالة تجريبية من الاختبار');
    await p.getByLabel('إرسال', { exact: true }).click();
    await shot(p, '42-chat-sent');
    // الإبلاغ عن دفعة
    await p.goto(`${base}/event/ev_4?claim=1`);
    await sleep(2600);
    await shot(p, '43-claim-sheet');
  },
  async dark(browser) {
    const p = await newPage(browser, true);
    await login(p, 'فرد');
    await shot(p, '50-home-dark');
    await p.getByRole('tab', { name: 'المبالغ' }).click();
    await shot(p, '51-dues-dark');
  },
};

(async () => {
  const browser = await chromium.launch();
  for (const [name, fn] of Object.entries(steps)) {
    if (only && !only.split(',').includes(name)) continue;
    try {
      await fn(browser);
    } catch (e) {
      errors.push(`step ${name} failed: ${e.message.split('\n')[0]}`);
    }
  }
  await browser.close();
  if (errors.length) {
    console.error('\n❌ errors:\n' + errors.join('\n'));
    process.exit(1);
  }
  console.log('\n✅ smoke passed');
})();
