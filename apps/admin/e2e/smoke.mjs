// اختبار دخان للوحة التحكم على البيانات التجريبية: يدخل كمدير، يزور كل الصفحات، ينشئ مناسبة بالمعالج وينشرها،
// يسجل دفعة ثم يلغيها بقيد عكسي، يقبل طلب تسجيل، يطبع تقريراً ويصدّره Excel — ويحفظ لقطات لكل صفحة.
// يفشل عند أي خطأ في الـ console أو تجاوز أفقي للعرض.
//
// الاستخدام (من جذر المستودع):
//   npm run build -w @albuomar/admin && node apps/admin/e2e/smoke.mjs
// إن لم يكن هناك خادم على BASE يُشغَّل `vite preview` تلقائياً من apps/admin/dist.
// المتغيرات: BASE (افتراضي http://localhost:4174) · SHOTS (مجلد اللقطات، افتراضي apps/admin/e2e/shots) · HEADED=1
import { spawn } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const here = dirname(fileURLToPath(import.meta.url));
const BASE = (process.env.BASE || 'http://localhost:4174').replace(/\/$/, '');
const SHOTS = process.env.SHOTS || join(here, 'shots');
mkdirSync(SHOTS, { recursive: true });

const failures = [];
const consoleErrors = [];
const log = (ok, msg) => {
  console.log(`${ok ? '✅' : '❌'} ${msg}`);
  if (!ok) failures.push(msg);
};

const stop = (proc) => { try { process.kill(-proc.pid, 'SIGTERM'); } catch { /* انتهت */ } };

async function ensureServer() {
  try {
    await fetch(BASE);
    return null;
  } catch {
    const port = new URL(BASE).port || '4174';
    // مجموعة عمليات مستقلة: نوقف npx و vite معاً في النهاية
    const proc = spawn('npx', ['vite', 'preview', '--port', port, '--strictPort'], { cwd: join(here, '..'), stdio: 'ignore', detached: true });
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 250));
      try { await fetch(BASE); return proc; } catch { /* ننتظر */ }
    }
    stop(proc);
    throw new Error(`تعذّر تشغيل الخادم على ${BASE}`);
  }
}

const server = await ensureServer();
const browser = await chromium.launch({ headless: !process.env.HEADED });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, locale: 'ar-IQ', acceptDownloads: true, colorScheme: 'light' });
// الطباعة: نعدّ الاستدعاءات بدل فتح نافذة الطباعة
await ctx.addInitScript(() => {
  window.__printed = 0;
  window.print = () => { window.__printed += 1; };
});
const page = await ctx.newPage();
page.on('console', (m) => { if (m.type() === 'error') consoleErrors.push(`[${page.url()}] ${m.text()}`); });
page.on('pageerror', (e) => consoleErrors.push(`[${page.url()}] ${e.message}`));

const settle = async () => {
  await page.waitForFunction(() => !document.querySelector('.loading'), null, { timeout: 10_000 });
  await page.waitForTimeout(250);
};
const shot = async (name, opts = {}) => {
  await page.waitForTimeout(350); // انتهاء حركات الظهور
  await page.screenshot({ path: join(SHOTS, `${name}.png`), fullPage: opts.full ?? true });
};
const checkOverflow = async (name) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  log(over <= 1, `${name}: لا تجاوز أفقي (${over}px)`);
};
const toast = async (text) => {
  await page.locator('.toast', { hasText: text }).first().waitFor({ timeout: 6000 });
};
const go = async (path, name) => {
  await page.goto(BASE + path);
  await settle();
  await checkOverflow(name);
  await shot(name);
};

try {
  // ── الدخول: بيانات نظيفة، ثم حساب فرد يُرفض بلطف، ثم المدير
  await page.goto(BASE + '/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByLabel('رقم الهاتف').waitFor();
  await shot('01-login');
  await page.getByRole('button', { name: 'فرد', exact: true }).click();
  await page.getByText('هذه اللوحة للمسؤولين').waitFor();
  log(true, 'حساب الفرد: رسالة «هذه اللوحة للمسؤولين»');
  await shot('01b-login-denied');
  await page.getByLabel('رقم الهاتف').fill('07700000001');
  await page.getByLabel('الرمز السري (٦ أرقام)').fill('135790');
  await page.getByRole('button', { name: 'دخول', exact: true }).click();
  await page.getByRole('heading', { name: 'نظرة عامة' }).waitFor();
  await settle();
  log(true, 'دخول المدير');
  await checkOverflow('overview');
  await shot('02-overview');

  // ── كل الصفحات
  const pages = [
    ['/events', '03-events'], ['/members', '04-members'], ['/requests', '05-requests'], ['/payments', '06-payments-record'],
    ['/payments?tab=list', '07-payments-list'], ['/payments?tab=claims', '08-payments-claims'], ['/fund', '09-fund'], ['/reports', '10-reports'],
    ['/posts', '11-posts'], ['/users', '12-users'], ['/settings', '13-settings'], ['/audit', '14-audit'], ['/chat', '15-chat'],
    ['/events/ev_3', '16-event-detail'],
  ];
  for (const [path, name] of pages) await go(path, name);

  // ── درج الفرد
  await go('/members', '04-members');
  await page.getByLabel('بحث').fill('سمير خليل');
  await page.waitForTimeout(400);
  await page.locator('tbody tr').first().click();
  await page.locator('.drawer').waitFor();
  await page.waitForTimeout(300);
  await shot('17-member-drawer', { full: false });
  await page.keyboard.press('Escape');
  await page.locator('.drawer').waitFor({ state: 'detached' });
  log(true, 'درج الفرد يفتح ويُغلق بـ Esc');

  // ── معالج المناسبة ← نشر
  await page.goto(BASE + '/events/new');
  await settle();
  await page.getByLabel('عنوان المناسبة').fill('فاتحة تجريبية — اختبار آلي');
  await page.getByLabel('النص', { exact: true }).fill('مساهمة العشيرة في مصاريف الفاتحة.');
  await page.getByLabel('لمن يُجمع (اختياري)').fill('أهل المرحوم');
  await shot('18-wizard-1-text');
  await page.getByRole('button', { name: /^التالي/ }).click();
  await page.getByLabel('المبلغ على كل فرد').fill('10 الف');
  await page.getByText('فقط عشرة آلاف دينار عراقي لا غير').waitFor();
  await shot('19-wizard-2-amount');
  await page.getByRole('button', { name: /^التالي/ }).click();
  await page.getByLabel('وزن انس سمير خليل').selectOption('0.5');
  await page.getByLabel('سبب انس سمير خليل').fill('طالب');
  await page.getByLabel('وزن يحيى زكريا يوسف').selectOption('0');
  await page.getByLabel('سبب يحيى زكريا يوسف').fill('مسافر');
  await shot('20-wizard-3-participants');
  await page.getByRole('button', { name: /^التالي/ }).click();
  await page.locator('.preview-hero').waitFor();
  const share = await page.locator('.preview-hero .main-figure b').innerText();
  log(share.includes('١٠٬٠٠٠'), `المعاينة الحية: حصة الفرد ${share}`);
  await shot('21-wizard-4-preview');
  await page.getByRole('button', { name: /^التالي/ }).click();
  await shot('22-wizard-5-review');
  await page.getByRole('button', { name: 'نشر المناسبة' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'نشر الآن', exact: true }).click();
  await page.waitForURL(/\/events\/ev_\d+$/, { timeout: 8000 });
  await settle();
  log(true, `نُشرت المناسبة: ${page.url().split('/').pop()}`);
  await checkOverflow('event-new');
  await shot('23-event-published');

  // ── تسجيل دفعة ← وصل ← طباعة
  await page.goto(BASE + '/payments');
  await settle();
  const combo = page.getByRole('combobox', { name: 'الفرد' });
  await combo.fill('احمد زكريا');
  await page.getByRole('option').first().waitFor();
  await combo.press('Enter');
  await page.locator('.picked').waitFor();
  await shot('24-payment-form');
  await page.getByRole('button', { name: /^حفظ الدفعة/ }).click();
  await page.getByRole('dialog').getByText('وصل استلام').waitFor();
  log(true, 'سُجّلت الدفعة وظهر الوصل');
  await shot('25-receipt', { full: false });
  await page.getByRole('button', { name: 'طباعة الوصل' }).click();
  await page.waitForFunction(() => window.__printed >= 1, null, { timeout: 4000 });
  log(true, 'طباعة الوصل استدعت نافذة الطباعة');
  await page.emulateMedia({ media: 'print' });
  await shot('26-receipt-print', { full: false });
  await page.emulateMedia({ media: 'screen' });
  await page.getByRole('button', { name: 'تم' }).click();

  // ── إلغاء بقيد عكسي
  await page.goto(BASE + '/payments?tab=list');
  await settle();
  const before = await page.locator('tbody tr.struck').count();
  await page.getByRole('button', { name: /^إلغاء الوصل/ }).first().click();
  await page.getByRole('alertdialog').waitFor();
  await page.getByRole('alertdialog').getByRole('button', { name: 'إلغاء الدفعة', exact: true }).click();
  await page.getByText('هذا الحقل مطلوب').waitFor();
  log(true, 'سبب الإلغاء إلزامي');
  await page.getByLabel('سبب الإلغاء (إلزامي)').fill('اختبار آلي: سُجّلت بالخطأ');
  await page.getByRole('alertdialog').getByRole('button', { name: 'إلغاء الدفعة', exact: true }).click();
  await toast('أُلغيت الدفعة بقيد عكسي');
  await settle();
  const after = await page.locator('tbody tr.struck').count();
  log(after >= before + 2, `القيد العكسي: الصفان مشطوبان (${before} ← ${after})`);
  await shot('27-payment-reversed', { full: false });

  // ── قبول طلب تسجيل
  await page.goto(BASE + '/requests');
  await settle();
  const pendingBefore = await page.getByRole('option').count();
  await page.getByRole('button', { name: /^قبول/ }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'قبول وربط', exact: true }).click();
  await toast('قُبل الطلب');
  await settle();
  const pendingAfter = await page.getByRole('option').count();
  log(pendingAfter === pendingBefore - 1, `قبول طلب التسجيل (${pendingBefore} ← ${pendingAfter})`);
  await shot('28-request-approved');

  // ── تقرير: طباعة + Excel
  await page.goto(BASE + '/reports');
  await settle();
  await page.getByLabel('غير الواصلين فقط').check();
  await page.waitForTimeout(200);
  const printedBefore = await page.evaluate(() => window.__printed);
  await page.getByRole('button', { name: 'طباعة / PDF' }).click();
  await page.waitForFunction((n) => window.__printed > n, printedBefore, { timeout: 4000 });
  await page.emulateMedia({ media: 'print' });
  await shot('29-report-print');
  await page.emulateMedia({ media: 'screen' });
  log(true, 'طباعة التقرير (معاينة A4)');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'تصدير Excel' }).click()]);
  // Chromium بلا واجهة يستبدل الأسماء العربية بـ«download» — نفحص المحتوى نفسه
  const file = join(SHOTS, 'report.xlsx');
  await download.saveAs(file);
  const XLSX = require('xlsx-js-style');
  const wb = XLSX.readFile(file, { cellStyles: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const head = ['A4', 'B4', 'C4', 'D4'].map((c) => ws[c]?.v).join('|');
  const rtl = !!wb.Workbook?.Views?.[0]?.RTL;
  const firstAmount = ws.C6?.v ?? ws.C5?.v;
  log(head === 'ت|الاسم|المتبقي|الملاحظات' && rtl && typeof firstAmount === 'number',
    `تصدير Excel: ${statSync(file).size} بايت، رأس «${head}»، RTL=${rtl}، المبالغ أرقام=${typeof firstAmount === 'number'}`);
  await shot('30-reports-unpaid');

  // ── الوضع الغامق + الهاتف
  await page.goto(BASE + '/');
  await settle();
  await page.getByRole('radio', { name: 'غامق' }).click();
  await page.waitForTimeout(200);
  await shot('31-overview-dark');
  await page.goto(BASE + '/events/new');
  await settle();
  await shot('32-wizard-dark');
  await page.goto(BASE + '/payments?tab=list');
  await settle();
  await shot('33-payments-dark', { full: false });
  await page.getByRole('radio', { name: 'فاتح' }).click();

  await page.setViewportSize({ width: 390, height: 844 });
  for (const [path, name] of [['/', '34-mobile-overview'], ['/members', '35-mobile-members'], ['/events/ev_3', '36-mobile-event']]) {
    await page.goto(BASE + path);
    await settle();
    await checkOverflow(name);
    await shot(name, { full: false });
  }
  await page.getByRole('button', { name: 'فتح القائمة' }).click();
  await page.waitForTimeout(300);
  await shot('37-mobile-menu', { full: false });
} catch (e) {
  log(false, `توقف الاختبار: ${e.message.split('\n')[0]}`);
  await page.screenshot({ path: join(SHOTS, 'zz-failure.png'), fullPage: true }).catch(() => {});
} finally {
  log(!consoleErrors.length, `أخطاء الـ console: ${consoleErrors.length}${consoleErrors.length ? `\n   ${consoleErrors.join('\n   ')}` : ''}`);
  await browser.close();
  if (server) stop(server);
  console.log(failures.length ? `\n${failures.length} فشل` : '\nكل الفحوص نجحت ✔');
  console.log(`اللقطات: ${SHOTS}`);
  process.exit(failures.length ? 1 : 0);
}
