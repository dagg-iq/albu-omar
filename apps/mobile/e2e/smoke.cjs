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

const steps = {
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
