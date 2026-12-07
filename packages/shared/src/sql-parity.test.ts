import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { allocate, DuesError, type AllocationRequest } from './dues';
import { memberStatement, eventSummary } from './ledger';
import { effectivePayments, eventOrder, type AppEvent, type PaymentRow } from './model';
import { verifyRegistration } from './match';
import { nameTokens, normalizeArabic } from './arabic';
import type { RosterEntry } from './types';

/**
 * تطابق نسخة الخادم (SQL في supabase/migrations) مع المنطق المختبر هنا، على آلاف الحالات العشوائية:
 *   allocate ↔ private.allocate · memberStatement/eventSummary ↔ private.ledger_lines/ledger_summary/event_progress
 *   normalizeArabic/nameTokens/verifyRegistration ↔ private.normalize_arabic/name_tokens/verify_registration
 *
 * يحتاج قاعدة اختبار فيها الـ migrations (يُشغّله supabase/tests/run.sh آلياً)، أو يدوياً:
 *   PG_PARITY=1 PGHOST=… PGPORT=… PGUSER=postgres PGDATABASE=albuomar_test npx vitest run src/sql-parity.test.ts
 * بدون PG_PARITY=1 يُتخطّى (لا يحتاج Postgres في الاختبارات العادية).
 */
const enabled = process.env.PG_PARITY === '1';

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** يشغّل SQL عبر psql (غير متزامن حتى لا يُحجب عامل vitest) ويعيد كل سطر ناتج */
function psql(sql: string): Promise<string[]> {
  return new Promise((resolve, reject) => {
    const child = execFile('psql', ['-X', '-q', '-At', '-v', 'ON_ERROR_STOP=1', '-d', process.env.PGDATABASE ?? 'albuomar_test'], {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, PGOPTIONS: '-c client_min_messages=warning' },
    }, (err, stdout, stderr) => (err ? reject(new Error(`${err.message}\n${stderr}`)) : resolve(stdout.split('\n').filter((l) => l.trim()))));
    child.stdin!.end(sql);
  });
}

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;
const arr = (xs: (number | null | undefined)[], type: string) =>
  `array[${xs.map((x) => (x === null || x === undefined ? 'null' : String(x))).join(',')}]::${type}[]`;

describe.skipIf(!enabled)('تطابق SQL مع packages/shared', () => {
  it('allocate: آلاف الحالات (حصص، فائض، أخطاء)', async () => {
    const r = rng(20261207);
    const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(r() * xs.length)]!;
    const WEIGHTS = [0, 0.25, 0.5, 0.75, 1, 1, 1, 1, 1.5, 2, 0.33, 0.01, 3.75, 99.99, 100];
    const BAD = [-1, 101, 0.333, 0.005, 1.001];
    const cases: { req: AllocationRequest; js: unknown }[] = [];
    for (let i = 0; i < 4000; i++) {
      const n = 1 + Math.floor(r() * (r() < 0.2 ? 200 : 25));
      const ids = Array.from({ length: n }, (_, k) => k + 1);
      if (r() < 0.02 && n > 1) ids[n - 1] = ids[0]!; // مكرر
      const participants = ids.map((id) => {
        const x = r();
        const weight = x < 0.01 ? pick(BAD) : x < 0.06 ? undefined : x < 0.15 ? 0 : pick(WEIGHTS);
        return weight === undefined ? { id } : { id, weight };
      });
      const step = r() < 0.01 ? pick([0, -250, 1.5]) : pick([1, 50, 250, 500, 1000, 5000, 7]);
      const amtKind = r();
      const amount =
        amtKind < 0.01 ? pick([0, -5, 2.5]) :
        amtKind < 0.03 ? 9_007_199_254_740_991 - Math.floor(r() * 1000) :
        amtKind < 0.5 ? Math.max(1, Math.floor(r() * 400)) * Math.max(1, Math.abs(step)) :
        1 + Math.floor(r() * (r() < 0.5 ? 50_000 : 50_000_000));
      const req: AllocationRequest = r() < 0.4
        ? { mode: 'perPerson', amount, step, participants }
        : { mode: 'total', method: r() < 0.5 ? 'exact' : 'roundUp', amount, step, participants };
      let js: unknown;
      try {
        const a = allocate(req);
        js = { shares: a.shares.map((s) => s.amount), total: a.total, surplus: a.surplus, payers: a.payers };
      } catch (e) {
        if (!(e instanceof DuesError)) throw e;
        js = { error: e.code };
      }
      cases.push({ req, js });
    }
    const sql = [
      `create or replace function pg_temp.try_alloc(i int, m text, me text, a numeric, s numeric, ids int[], w numeric[]) returns text
       language plpgsql as $$ declare h text; begin
         return json_build_object('i', i, 'r', private.allocate(m, me, a, s, ids, w))::text;
       exception when others then get stacked diagnostics h = pg_exception_hint;
         return json_build_object('i', i, 'r', json_build_object('error', coalesce(replace(h, 'dues:', ''), sqlerrm)))::text;
       end $$;`,
      ...cases.map(({ req }, i) =>
        `select pg_temp.try_alloc(${i}, ${lit(req.mode === 'perPerson' ? 'per_person' : 'total')}, ${lit(req.mode === 'total' ? (req.method === 'roundUp' ? 'round_up' : 'exact') : 'exact')}, ${req.amount}, ${req.step}, ${arr(req.participants.map((p) => p.id), 'int')}, ${arr(req.participants.map((p) => p.weight), 'numeric')});`),
    ].join('\n');
    const rows = (await psql(sql)).map((l) => JSON.parse(l) as { i: number; r: Record<string, unknown> });
    expect(rows).toHaveLength(cases.length);
    let errors = 0;
    for (const row of rows) {
      const js = cases[row.i]!.js as Record<string, unknown>;
      if ('error' in js) errors++;
      expect({ i: row.i, ...row.r }).toEqual({ i: row.i, ...js });
    }
    // الحالات تغطي النجاح والأخطاء معاً
    expect(errors).toBeGreaterThan(50);
    expect(errors).toBeLessThan(cases.length / 2);
  }, 180_000);

  it('كشف الحساب ونسبة الجمع: مئات السيناريوهات (محددة، عامة، زائدة، ملغاة، مناسبات ملغاة ومسودات)', async () => {
    const r = rng(1446);
    const BASE = Date.parse('2030-01-01T00:00:00Z');
    const statuses = ['published', 'published', 'published', 'closed', 'draft', 'cancelled'] as const;
    let memberSeq = 900_000;
    let evSeq = 0;
    let paySeq = 0;
    let receipt = 2_000_000_000;
    const usedTimes = new Set<number>();
    const time = () => {
      let t: number;
      do t = BASE + Math.floor(r() * 10_000_000) * 1000; while (usedTimes.has(t));
      usedTimes.add(t);
      return new Date(t).toISOString();
    };
    const uuid = (prefix: string, n: number) => `${prefix}${n.toString(16).padStart(12, '0')}`;
    const PROFILE = '00000000-0000-0000-0000-00000000fa11';
    const allEvents: AppEvent[] = [];
    const dues: { eventId: string; memberId: number; amount: number }[] = [];
    const payments: PaymentRow[] = [];
    const members: number[] = [];
    for (let s = 0; s < 400; s++) {
      const evs: AppEvent[] = Array.from({ length: 1 + Math.floor(r() * 6) }, () => {
        const status = statuses[Math.floor(r() * statuses.length)]!;
        const createdAt = time();
        const e = {
          id: uuid('00000000-0000-4000-8000-', ++evSeq), status, createdAt,
          publishedAt: status === 'draft' || (status === 'cancelled' && r() < 0.5) ? null : time(),
        } as AppEvent;
        allEvents.push(e);
        return e;
      });
      const ms = Array.from({ length: 1 + Math.floor(r() * 4) }, () => ++memberSeq);
      members.push(...ms);
      for (const m of ms) {
        for (const e of evs) {
          if (e.status !== 'draft' && r() < 0.75) dues.push({ eventId: e.id, memberId: m, amount: r() < 0.1 ? 0 : (1 + Math.floor(r() * 40)) * 250 });
        }
        const mine: PaymentRow[] = [];
        for (let k = Math.floor(r() * 7); k > 0; k--) {
          const ev = r() < 0.3 ? null : evs[Math.floor(r() * evs.length)]!;
          const p: PaymentRow = {
            id: uuid('00000000-0000-4000-9000-', ++paySeq), memberId: m, eventId: ev?.id ?? null,
            amount: r() < 0.7 ? (1 + Math.floor(r() * 40)) * 250 : 1 + Math.floor(r() * 30_000), method: 'cash', receivedBy: PROFILE,
            receiptNo: ++receipt, note: null, reversesId: null, createdAt: time(),
          };
          mine.push(p);
          payments.push(p);
        }
        // إلغاء بعضها بقيد عكسي (مرة واحدة فقط)
        for (const p of mine) {
          if (r() < 0.2) {
            payments.push({ ...p, id: uuid('00000000-0000-4000-9000-', ++paySeq), receiptNo: ++receipt, reversesId: p.id, createdAt: time() });
          }
        }
      }
    }

    const order = eventOrder(allEvents);
    const live = new Set(order);
    const liveDues = dues.filter((d) => live.has(d.eventId));
    const eff = effectivePayments(payments);
    const statements = members.map((m) => memberStatement(m, order, liveDues, eff));

    const sqlEvents = allEvents.map((e) => `(${lit(e.id)}, 'x', 'total', 1000, ${lit(e.createdAt)})`).join(',\n');
    const sqlDues = dues.map((d) => `(${lit(d.eventId)}, ${d.memberId}, 1, ${d.amount}, null)`).join(',\n');
    const sqlPays = (rows: PaymentRow[]) =>
      rows.map((p) => `(${lit(p.id)}, ${p.memberId}, ${p.eventId ? lit(p.eventId) : 'null'}, ${p.amount}, ${lit(PROFILE)}, ${p.receiptNo}, ${p.reversesId ? lit(p.reversesId) : 'null'}, ${lit(p.createdAt)})`).join(',\n');
    const sql = `
      begin;
      insert into auth.users (id, email) values (${lit(PROFILE)}, '07999999999@albuomar.local');
      update public.profiles set status = 'approved', role = 'admin' where id = ${lit(PROFILE)};
      select set_config('request.jwt.claims', json_build_object('sub', ${lit(PROFILE)})::text, true);
      insert into public.members (id, full_name, branch) select x, 'فرد اختبار ' || x, 'khalil' from unnest(${arr(members, 'int')}) x;
      insert into public.events (id, title, mode, amount, created_at) values ${sqlEvents};
      insert into public.event_dues (event_id, member_id, weight, amount, exempt_reason) values ${sqlDues};
      ${allEvents.filter((e) => e.status !== 'draft').map((e) => `update public.events set status = '${e.status}', published_at = ${e.publishedAt ? lit(e.publishedAt) : 'null'} where id = ${lit(e.id)};`).join('\n')}
      insert into public.payments (id, member_id, event_id, amount, received_by, receipt_no, reverses_id, created_at) values ${sqlPays(payments.filter((p) => !p.reversesId))};
      insert into public.payments (id, member_id, event_id, amount, received_by, receipt_no, reverses_id, created_at) values ${sqlPays(payments.filter((p) => p.reversesId))};
      analyze public.events; analyze public.event_dues; analyze public.payments; analyze public.members;
      select json_build_object('kind', 'lines', 'm', member_id, 'lines', json_agg(json_build_object('eventId', event_id, 'due', due, 'paid', paid, 'remaining', remaining, 'status', status) order by ord))
        from private.ledger_lines() where member_id >= 900000 group by member_id;
      select json_build_object('kind', 'sum', 'm', member_id, 'totalDue', total_due, 'totalPaid', total_paid, 'outstanding', outstanding, 'credit', credit)
        from private.ledger_summary() where member_id >= 900000;
      select json_build_object('kind', 'progress', 'eventId', event_id, 'members', members, 'paidCount', paid_count, 'totalDue', total_due, 'collected', collected, 'percent', percent)
        from public.event_progress() where event_id::text like '00000000-0000-4000-8000-%';
      rollback;`;
    const rows = (await psql(sql)).filter((l) => l.startsWith('{')).map((l) => JSON.parse(l) as Record<string, unknown>);
    const lines = new Map(rows.filter((x) => x.kind === 'lines').map((x) => [x.m as number, x.lines]));
    const sums = new Map(rows.filter((x) => x.kind === 'sum').map((x) => [x.m as number, x]));
    let withCredit = 0;
    let withLines = 0;
    for (const st of statements) {
      expect({ m: st.memberId, lines: lines.get(st.memberId) ?? [] }).toEqual({ m: st.memberId, lines: st.lines });
      const s = sums.get(st.memberId);
      expect({ m: st.memberId, totalDue: s?.totalDue ?? 0, totalPaid: s?.totalPaid ?? 0, outstanding: s?.outstanding ?? 0, credit: s?.credit ?? 0 })
        .toEqual({ m: st.memberId, totalDue: st.totalDue, totalPaid: st.totalPaid, outstanding: st.outstanding, credit: st.credit });
      if (st.credit) withCredit++;
      if (st.lines.some((l) => l.status === 'partial')) withLines++;
    }
    expect(withCredit).toBeGreaterThan(20);
    expect(withLines).toBeGreaterThan(20);

    const progress = rows.filter((x) => x.kind === 'progress');
    expect(progress).toHaveLength(order.length);
    for (const p of progress) {
      const s = eventSummary(p.eventId as string, statements);
      expect(p).toEqual({ kind: 'progress', eventId: s.eventId, members: s.members - s.exempt, paidCount: s.paid, totalDue: s.totalDue, collected: s.collected, percent: s.percent });
    }
  }, 180_000);

  it('توحيد الأسماء العربية: آلاف النصوص العشوائية', async () => {
    const r = rng(77);
    const POOL = [
      ...'ابتثجحخدذرزسشصضطظعغفقكلمنهويءآأإؤئىةـ',
      'ً', 'ٌ', 'ٍ', 'َ', 'ُ', 'ِ', 'ّ', 'ْ', 'ٰ', 'ٱ', 'ی', 'ک', 'ۍ', 'ؐ', 'ۖ', 'ۭ', '٠', '٣', '١',
      ' ', ' ', ' ', ' ', '\t', ' ', '　', '﻿', ' ', 'a', 'Z', '7', '-', '.', '(', '—', 'é', '‌', '‍',
      'عبد ', ' الله', ' الدين', 'ابو ', 'ال',
    ];
    const strs = Array.from({ length: 3000 }, () => Array.from({ length: Math.floor(r() * 25) }, () => POOL[Math.floor(r() * POOL.length)]!).join(''));
    const sql = strs.map((s, i) => `select json_build_object('i', ${i}, 'n', private.normalize_arabic(${lit(s)}), 't', private.name_tokens(${lit(s)}));`).join('\n');
    const rows = (await psql(sql)).map((l) => JSON.parse(l) as { i: number; n: string; t: string[] });
    expect(rows).toHaveLength(strs.length);
    for (const row of rows) {
      const s = strs[row.i]!;
      expect({ s, n: row.n, t: row.t }).toEqual({ s, n: normalizeArabic(s), t: nameTokens(s) });
    }
  }, 120_000);

  it('verifyRegistration: القرار والأسباب والمرشحون (على القائمة والحسابات في قاعدة الاختبار)', async () => {
    const r = rng(9);
    const meta = JSON.parse((await psql(`select json_build_object(
      'roster', (select json_agg(json_build_object('no', id, 'name', full_name, 'fatherNo', father_id, 'branch', branch) order by id) from public.members where status = 'active'),
      'claimed', (select coalesce(json_agg(member_id), '[]') from public.profiles where member_id is not null and status <> 'rejected'));`))[0]!) as {
      roster: RosterEntry[]; claimed: number[];
    };
    const roster = meta.roster;
    const claimed = new Set(meta.claimed);
    const LETTERS = [...'ابتثجحخدرزسشصعفقكلمنهوي'];
    const mutate = (w: string) => {
      const c = [...w];
      const k = Math.floor(r() * 5);
      const at = Math.floor(r() * c.length);
      if (k === 0) c[at] = LETTERS[Math.floor(r() * LETTERS.length)]!;
      else if (k === 1 && c.length > 1 && at > 0) [c[at - 1], c[at]] = [c[at]!, c[at - 1]!];
      else if (k === 2) c.splice(at, 0, 'َ');
      else if (k === 3) c.splice(at, 1);
      else return w.replace('ا', 'أ').replace('ه', 'ة');
      return c.join('');
    };
    const variant = (name: string) => {
      const t = name.split(' ');
      const x = r();
      if (x < 0.35) return name;
      if (x < 0.75) { const i = Math.floor(r() * t.length); t[i] = mutate(t[i]!); return t.join(' '); }
      if (x < 0.85) return t.slice(0, 2).join(' ');
      if (x < 0.9) return `${t.join('  ')} البو عمر`;
      return t.map((w) => (r() < 0.5 ? mutate(w) : w)).join(' ');
    };
    const cases = Array.from({ length: 500 }, () => {
      const base = roster[Math.floor(r() * roster.length)]!.name;
      const other = roster[Math.floor(r() * roster.length)]!.name;
      const typed = r() < 0.05 ? 'سعد كريم ناصر' : variant(base);
      const cardName = r() < 0.1 ? other : variant(base);
      const ct = cardName.split(' ');
      const card = r() < 0.12 ? null : { first: ct[0] ?? '', father: ct[1] ?? '', grandfather: ct[2] ?? '', surname: 'البو عمر' };
      return { typed, card };
    });
    const sql = cases.map((c, i) => `select json_build_object('i', ${i}, 'v', private.verify_registration(${lit(c.typed)}, ${c.card ? lit(JSON.stringify(c.card)) + '::jsonb' : 'null'}));`).join('\n');
    const rows = (await psql(sql)).map((l) => JSON.parse(l) as { i: number; v: { decision: string; member_no: number | null; reasons: string[]; candidates: { no: number; level: string; score: number }[] } });
    expect(rows).toHaveLength(cases.length);
    const seen = new Set<string>();
    for (const row of rows) {
      const c = cases[row.i]!;
      const js = verifyRegistration({ typedName: c.typed, card: c.card, roster, claimed });
      seen.add(js.decision);
      expect({ ...c, decision: row.v.decision, memberNo: row.v.member_no, reasons: row.v.reasons, candidates: row.v.candidates.map((x) => [x.no, x.level, x.score]) })
        .toEqual({ ...c, decision: js.decision, memberNo: js.memberNo, reasons: js.reasons, candidates: js.candidates.map((x) => [x.no, x.level, x.score]) });
    }
    expect([...seen].sort()).toEqual(['approve', 'reject', 'review']);
  }, 180_000);
  it('SupabaseBackend يستدعي دوالاً وجداول موجودة بأسماء معاملات صحيحة', async () => {
    const src = readFileSync(new URL('./supabase-backend.ts', import.meta.url), 'utf8');
    const meta = JSON.parse((await psql(`select json_build_object(
      'fns', (select json_object_agg(proname, json_build_object('args', coalesce(proargnames[1:pronargs], '{}'), 'required', pronargs - pronargdefaults,
        'exec', has_function_privilege('authenticated', p.oid, 'execute')))
        from pg_proc p where pronamespace = 'public'::regnamespace),
      'cols', (select json_object_agg(table_name, cols) from (select table_name, json_agg(column_name) cols from information_schema.columns
        where table_schema = 'public' group by 1) x));`))[0]!) as {
      fns: Record<string, { args: string[]; required: number; exec: boolean }>; cols: Record<string, string[]>;
    };
    const calls = [...src.matchAll(/rpc(?:<[^>]*>)?\('([a-z_]+)'(?:,\s*\{([^}]*)\})?/g)];
    expect(calls.length).toBeGreaterThan(40);
    for (const [, fn, body] of calls) {
      const f = meta.fns[fn!];
      expect(f, `دالة غير موجودة: ${fn}`).toBeDefined();
      expect(f!.exec, `الدالة ${fn} غير متاحة للمستخدم`).toBe(true);
      const keys = [...(body ?? '').matchAll(/(p_[a-z_]+):/g)].map((m) => m[1]!);
      for (const k of keys) expect(f!.args, `${fn}: معامل غير معروف ${k}`).toContain(k);
      for (const a of f!.args.slice(0, f!.required)) expect(keys, `${fn}: معامل إلزامي ناقص ${a}`).toContain(a);
    }
    for (const [, table, rest] of src.matchAll(/from\('([a-z_]+)'\)\.select\('[^']*'\)([^;\n]*)/g)) {
      const cols = meta.cols[table!];
      expect(cols, `جدول غير موجود: ${table}`).toBeDefined();
      for (const [, c] of rest!.matchAll(/\.(?:eq|order)\('([a-z_]+)'/g)) expect(cols, `${table}.${c}`).toContain(c);
    }
    // وأسماء أعمدة التحويل موجودة فعلاً
    for (const [t, fields] of Object.entries({ payments: ['receipt_no', 'reverses_id', 'received_by'], event_dues: ['position', 'exempt_reason'], profiles: ['avatar_url', 'app_version'] })) {
      for (const c of fields) expect(meta.cols[t]).toContain(c);
    }
  }, 60_000);
});
