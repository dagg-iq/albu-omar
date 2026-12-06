// يولّد packages/shared/src/roster-data.ts من data/roster.tsv (المصدر الوحيد لقائمة البالغين).
// الاستعمال: npm run roster:gen   — واختبار roster.test.ts يفشل إن نُسي التوليد بعد تعديل الملف.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
export function renderRoster(tsv) {
  const lines = tsv.replace(/\r/g, '').split('\n').filter((l) => l.trim());
  const header = lines.shift();
  if (header !== 'no\tname\tfather_no\tbranch\tcorrected_from') throw new Error('ترويسة roster.tsv غير متوقعة');
  const rows = lines.map((l, i) => {
    const [no, name, father, branch, fix] = l.split('\t');
    if (!/^\d+$/.test(no) || !name?.trim() || !branch) throw new Error(`سطر غير صالح ${i + 2}: ${l}`);
    return `  { no: ${Number(no)}, name: ${JSON.stringify(name.trim())}, fatherNo: ${father ? Number(father) : 'null'}, branch: ${JSON.stringify(branch)}${fix ? `, correctedFrom: ${JSON.stringify(fix)}` : ''} },`;
  });
  return `// ⚠️ ملف مولَّد — لا تعدّله يدوياً. المصدر: data/roster.tsv ← npm run roster:gen\nimport type { RosterEntry } from './types';\n\nexport const ROSTER: readonly RosterEntry[] = [\n${rows.join('\n')}\n];\n`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const out = renderRoster(readFileSync(join(root, 'data/roster.tsv'), 'utf8'));
  writeFileSync(join(root, 'packages/shared/src/roster-data.ts'), out);
  console.log('✓ roster-data.ts');
}
