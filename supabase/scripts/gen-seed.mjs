#!/usr/bin/env node
// يولّد supabase/seed.sql من data/roster.tsv (المصدر الوحيد لقائمة البالغين — القرار ١١).
//   node supabase/scripts/gen-seed.mjs          ← يكتب الملف
//   node supabase/scripts/gen-seed.mjs --check  ← يفشل إن كان الملف غير مطابق (يُشغَّل في tests/run.sh)
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tsv = readFileSync(join(root, 'data', 'roster.tsv'), 'utf8');
const BRANCHES = new Set(['khalil', 'qasim', 'sultan', 'khalaf']);

const rows = tsv
  .split('\n')
  .slice(1)
  .filter((l) => l.trim())
  .map((line, i) => {
    const [no, name, fatherNo, branch] = line.split('\t');
    const id = Number(no);
    if (!Number.isSafeInteger(id) || id <= 0) throw new Error(`رقم غير صالح في السطر ${i + 2}: ${no}`);
    if (!name?.trim()) throw new Error(`اسم فارغ في السطر ${i + 2}`);
    if (!BRANCHES.has(branch?.trim())) throw new Error(`فرع غير معروف في السطر ${i + 2}: ${branch}`);
    const father = fatherNo?.trim() ? Number(fatherNo) : null;
    return { id, name: name.trim(), father, branch: branch.trim(), sort: i + 1 };
  });

const q = (s) => `'${s.replace(/'/g, "''")}'`;
const values = rows
  .map((r) => `  (${r.id}, ${q(r.name)}, ${r.father ?? 'null'}, '${r.branch}', ${r.sort})`)
  .join(',\n');

const out = `-- ⚠️ مولَّد آلياً من data/roster.tsv بأمر: node supabase/scripts/gen-seed.mjs — لا تعدّله يدوياً.
-- قائمة البالغين (${rows.length} فرداً). آمن لإعادة التشغيل: لا يغيّر فرداً موجوداً (التعديلات اللاحقة من لوحة التحكم تبقى).
-- الإعدادات الافتراضية ومحادثات النظام تُنشأ في الـ migrations نفسها.

insert into public.members (id, full_name, father_id, branch, sort_order) values
${values}
on conflict (id) do nothing;
`;

const target = join(root, 'supabase', 'seed.sql');
if (process.argv.includes('--check')) {
  let current = '';
  try {
    current = readFileSync(target, 'utf8');
  } catch {}
  if (current !== out) {
    console.error('supabase/seed.sql لا يطابق data/roster.tsv — شغّل: node supabase/scripts/gen-seed.mjs');
    process.exit(1);
  }
  console.log(`seed.sql مطابق (${rows.length} فرداً)`);
} else {
  writeFileSync(target, out);
  console.log(`كُتب supabase/seed.sql (${rows.length} فرداً)`);
}
