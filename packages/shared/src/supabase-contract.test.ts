import { execFile } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

/**
 * عقد الواجهة بين SupabaseBackend (ما يستدعيه التطبيق واللوحة) وقاعدة البيانات الحقيقية:
 * كل rpc('اسم', {p_…}) يطابق دالة موجودة في public بنفس أسماء المعاملات (وكل معامل إلزامي مُرسل)،
 * ودالة واحدة بلا تحميل زائد (PostgREST يرفض الغموض)، ومسموحة للدور authenticated؛
 * وكل جدول يُقرأ مباشرة موجود ومقروء، وأعمدته المذكورة (select/eq/order) موجودة؛
 * وكل bucket ودالة Edge مستعملة موجودة في المشروع.
 *
 * يحتاج قاعدة اختبار فيها الـ migrations (يُشغّله supabase/tests/run.sh مع اختبار التطابق):
 *   PG_PARITY=1 PGDATABASE=albuomar_test npx vitest run src/supabase-contract.test.ts
 */
const enabled = process.env.PG_PARITY === '1';
const src = readFileSync(new URL('./supabase-backend.ts', import.meta.url), 'utf8');
const root = new URL('../../../', import.meta.url).pathname;

function psql(sql: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    execFile('psql', ['-X', '-q', '-At', '-F', '\t', '-v', 'ON_ERROR_STOP=1', '-d', process.env.PGDATABASE ?? 'albuomar_test', '-c', sql], {
      encoding: 'utf8',
      env: { ...process.env, PGOPTIONS: '-c client_min_messages=warning' },
    }, (err, stdout, stderr) => (err ? reject(new Error(`${err.message}\n${stderr}`)) : resolve(stdout.split('\n').filter((l) => l.trim()))));
  });
}

/** نص الكائن {…} الذي يبدأ عند الموضع i (بموازنة الأقواس) */
function objectAt(text: string, i: number): string {
  let depth = 0;
  for (let j = i; j < text.length; j++) {
    if (text[j] === '{') depth++;
    else if (text[j] === '}' && --depth === 0) return text.slice(i, j + 1);
  }
  return '';
}

interface RpcCall { name: string; keys: string[]; line: number }
function rpcCalls(): RpcCall[] {
  const out: RpcCall[] = [];
  const re = /\.rpc(?:<[^>(]*>)?\('([a-z_0-9]+)'\s*(,\s*\{)?/g;
  for (let m; (m = re.exec(src)); ) {
    const line = src.slice(0, m.index).split('\n').length;
    let keys: string[] = [];
    if (m[2]) {
      const obj = objectAt(src, m.index + m[0].length - 1);
      // مفاتيح المستوى الأول فقط
      let depth = 0;
      let top = '';
      for (const ch of obj) {
        if (ch === '{' || ch === '(' || ch === '[') depth++;
        if (depth === 1) top += ch;
        if (ch === '}' || ch === ')' || ch === ']') depth--;
      }
      keys = [...top.matchAll(/\b(p_[a-z_0-9]+)\s*:/g)].map((k) => k[1]!);
    }
    out.push({ name: m[1]!, keys, line });
  }
  return out;
}

interface TableUse { table: string; columns: string[]; line: number }
function tableUses(): TableUse[] {
  const out: TableUse[] = [];
  const re = /this\.sb\.from\('([a-z_]+)'\)/g;
  for (let m; (m = re.exec(src)); ) {
    const line = src.slice(0, m.index).split('\n').length;
    // سلسلة الاستعلام حتى نهاية العبارة
    const rest = src.slice(m.index + m[0].length, m.index + m[0].length + 400).split(/;\s*\n|\n\s*\n/)[0]!;
    const cols = new Set<string>();
    const sel = /\.select\('([^']*)'/.exec(rest);
    if (sel && sel[1]!.trim() !== '*') for (const c of sel[1]!.split(',')) cols.add(c.trim().split(/[\s:(]/)[0]!);
    for (const f of rest.matchAll(/\.(?:eq|neq|in|gte|lte|gt|lt|is|order)\('([a-z_]+)'/g)) cols.add(f[1]!);
    out.push({ table: m[1]!, columns: [...cols].filter(Boolean), line });
  }
  return out;
}

describe.skipIf(!enabled)('عقد SupabaseBackend مع قاعدة البيانات', () => {
  const fns = new Map<string, { args: string[]; required: number; overloads: number; exec: boolean }>();

  beforeAll(async () => {
    const rows = await psql(`
      select p.proname,
             coalesce(array_to_string(p.proargnames, ','), ''),
             coalesce(array_to_string(p.proargmodes::text[], ','), ''),
             p.pronargs, p.pronargdefaults,
             has_function_privilege('authenticated', p.oid, 'execute')
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public'`);
    for (const r of rows) {
      const [name, names, modes, nargs, ndef, exec] = r.split('\t');
      const all = names ? names!.split(',') : [];
      const md = modes ? modes!.split(',') : all.map(() => 'i');
      // المعاملات الداخلة فقط (لا أعمدة returns table)
      const args = all.filter((_, i) => md[i] === 'i' || md[i] === 'b');
      const prev = fns.get(name!);
      fns.set(name!, { args, required: Number(nargs) - Number(ndef), overloads: (prev?.overloads ?? 0) + 1, exec: exec === 't' });
    }
  });

  it('كل استدعاء rpc يطابق دالة حقيقية بمعاملاتها', () => {
    const calls = rpcCalls();
    expect(calls.length).toBeGreaterThan(30);
    const problems: string[] = [];
    for (const c of calls) {
      const f = fns.get(c.name);
      if (!f) { problems.push(`سطر ${c.line}: الدالة public.${c.name} غير موجودة`); continue; }
      if (f.overloads > 1) problems.push(`سطر ${c.line}: public.${c.name} لها ${f.overloads} نسخ (PostgREST لا يميّز بينها)`);
      if (!f.exec) problems.push(`سطر ${c.line}: public.${c.name} غير مسموحة للدور authenticated`);
      for (const k of c.keys) if (!f.args.includes(k)) problems.push(`سطر ${c.line}: ${c.name} لا تقبل ${k} (معاملاتها: ${f.args.join(', ') || 'لا شيء'})`);
      for (const a of f.args.slice(0, f.required)) if (!c.keys.includes(a)) problems.push(`سطر ${c.line}: ${c.name} تحتاج ${a}`);
    }
    expect(problems).toEqual([]);
  });

  it('الجداول المقروءة مباشرة موجودة ومقروءة وأعمدتها صحيحة', async () => {
    const uses = tableUses();
    expect(uses.length).toBeGreaterThan(5);
    const problems: string[] = [];
    for (const u of uses) {
      const [ok] = await psql(`select coalesce(has_table_privilege('authenticated', to_regclass('public.${u.table}'), 'select'), false)`);
      if (ok !== 't') { problems.push(`سطر ${u.line}: public.${u.table} غير موجود أو غير مقروء لـ authenticated`); continue; }
      const cols = new Set(await psql(`select column_name from information_schema.columns where table_schema = 'public' and table_name = '${u.table}'`));
      for (const c of u.columns) if (!cols.has(c)) problems.push(`سطر ${u.line}: ${u.table}.${c} غير موجود`);
    }
    expect(problems).toEqual([]);
  });

  it('أعمدة ما تعيده الدوال والجداول تكفي محوّلات الصفوف (toEvent، toPayment…)', async () => {
    // حقول كل محوّل: r.field
    const mappers = new Map<string, string[]>();
    for (const m of src.matchAll(/export const (to[A-Z]\w+) = \(r: Row\)[^=]*=> \(\{([\s\S]*?)\}\);/g)) {
      mappers.set(m[1]!, [...new Set([...m[2]!.matchAll(/\br\.([a-z_]+)/g)].map((x) => x[1]!))]);
    }
    expect(mappers.size).toBeGreaterThan(8);
    const lines = src.split('\n');
    const problems: string[] = [];
    let checked = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i]!;
      const used = [...line.matchAll(/\b(to[A-Z]\w+)\b/g)].map((x) => x[1]!).filter((n) => mappers.has(n));
      if (!used.length) continue;
      let cols: string[] | null = null;
      const rpc = /\.rpc(?:<[^>(]*>)?\('([a-z_0-9]+)'/.exec(line);
      const tbl = /this\.sb\.from\('([a-z_]+)'\)/.exec(line);
      if (rpc) {
        // أعمدة الناتج: returns table(...) أو returns [setof] <جدول>
        const rows = await psql(`
          select coalesce((select string_agg(a.attname, ',') from pg_attribute a join pg_type t on t.typrelid = a.attrelid
                            where t.oid = p.prorettype and a.attnum > 0 and not a.attisdropped), ''),
                 coalesce((select string_agg(n, ',') from unnest(p.proargnames, p.proargmodes::text[]) as x(n, m) where m = 't'), '')
          from pg_proc p join pg_namespace ns on ns.oid = p.pronamespace where ns.nspname = 'public' and p.proname = '${rpc[1]}'`);
        const [composite, table] = (rows[0] ?? '\t').split('\t');
        const list = (table || composite || '').split(',').filter(Boolean);
        cols = list.length ? list : null; // jsonb/scalar: لا يُفحص هنا
      } else if (tbl) {
        cols = await psql(`select column_name from information_schema.columns where table_schema = 'public' and table_name = '${tbl[1]}'`);
      }
      if (!cols) continue;
      const have = new Set(cols);
      for (const mp of used) {
        checked++;
        const missing = mappers.get(mp)!.filter((f) => !have.has(f));
        if (missing.length) problems.push(`سطر ${i + 1}: ${mp} يقرأ ${missing.join(', ')} وليست في ناتج ${rpc ? rpc[1] : tbl![1]}`);
      }
    }
    expect(checked).toBeGreaterThan(15);
    expect(problems).toEqual([]);
  });

  it('مخازن الملفات ودوال Edge المستعملة موجودة', () => {
    const storage = readdirSync(join(root, 'supabase/migrations')).filter((f) => f.endsWith('_storage.sql')).map((f) => readFileSync(join(root, 'supabase/migrations', f), 'utf8')).join('\n');
    const buckets = new Set([...src.matchAll(/(?:upload|storage\.from)\('([a-z-]+)'/g)].map((m) => m[1]!));
    expect(buckets.size).toBeGreaterThan(0);
    for (const b of buckets) expect(storage, `bucket ${b}`).toContain(`('${b}', '${b}'`);
    const fnsUsed = new Set([...src.matchAll(/this\.invoke(?:<[^>(]*>)?\('([a-z-]+)'/g)].map((m) => m[1]!));
    expect(fnsUsed.size).toBeGreaterThan(0);
    for (const f of fnsUsed) expect(existsSync(join(root, 'supabase/functions', f, 'index.ts')), `function ${f}`).toBe(true);
  });
});
