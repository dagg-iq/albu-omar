import { nameTokens } from './arabic';
import type { BranchKey, RosterEntry } from './types';

/** فروع البو عمر (العناوين مبدئية — تُؤكَّد مع الشيخ) */
export const BRANCHES: Record<BranchKey, { title: string; short: string }> = {
  khalil: { title: 'ذرية الحاج خليل عبدو', short: 'الحاج خليل' },
  qasim: { title: 'ذرية الحاج قاسم عبدو', short: 'الحاج قاسم' },
  sultan: { title: 'ذرية سلطان', short: 'سلطان' },
  khalaf: { title: 'ذرية خلف', short: 'خلف' },
};

/**
 * يستنتج الأب من الاسم الثلاثي: أب «سعدي مهدي صالح» هو من اسمه «مهدي صالح …».
 * إن تشابه أكثر من أب محتمل (مثل «شهاب احمد خليل» و«شهاب احمد خلف») يؤخذ أقرب من يسبقه في القائمة،
 * لأن القائمة مرتبة بالأسر. يُستعمل لاقتراح الشجرة؛ الشجرة المعتمدة محفوظة في data/roster.tsv.
 */
export function inferParents(entries: readonly { no: number; name: string }[]): Map<number, number> {
  const toks = entries.map((e) => nameTokens(e.name));
  const result = new Map<number, number>();
  entries.forEach((e, i) => {
    const t = toks[i]!;
    if (t.length < 3) return;
    const cands: number[] = [];
    toks.forEach((u, j) => {
      if (j !== i && u[0] === t[1] && u[1] === t[2]) cands.push(j);
    });
    if (!cands.length) return;
    const before = cands.filter((j) => j < i);
    result.set(e.no, entries[before.length ? before[before.length - 1]! : cands[0]!]!.no);
  });
  return result;
}

export function childrenOf(roster: readonly RosterEntry[], no: number): RosterEntry[] {
  return roster.filter((r) => r.fatherNo === no);
}

/** كل الأبناء والأحفاد (بلا الشخص نفسه) */
export function descendantsOf(roster: readonly RosterEntry[], no: number): RosterEntry[] {
  const out: RosterEntry[] = [];
  const seen = new Set<number>([no]);
  const queue = [no];
  while (queue.length) {
    const cur = queue.shift()!;
    for (const c of childrenOf(roster, cur)) {
      if (seen.has(c.no)) continue; // حماية من حلقة خاطئة في البيانات
      seen.add(c.no);
      out.push(c);
      queue.push(c.no);
    }
  }
  return out;
}

/** سلسلة النسب الكاملة المعروفة: «سعدي مهدي صالح خليل عبدو» */
export function lineage(roster: readonly RosterEntry[], no: number): string {
  const byNo = new Map(roster.map((r) => [r.no, r]));
  let cur = byNo.get(no);
  if (!cur) throw new RangeError(`رقم غير موجود: ${no}`);
  const parts: string[] = [];
  const seen = new Set<number>();
  while (cur.fatherNo !== null && byNo.has(cur.fatherNo) && !seen.has(cur.no)) {
    seen.add(cur.no);
    parts.push(cur.name.split(/\s+/)[0]!);
    cur = byNo.get(cur.fatherNo)!;
  }
  parts.push(...cur.name.split(/\s+/));
  return parts.join(' ');
}

/** فحص سلامة القائمة: أرقام فريدة، آباء موجودون، بلا حلقات، الاسم ثلاثي */
export function validateRoster(roster: readonly RosterEntry[]): string[] {
  const errors: string[] = [];
  const nos = new Set<number>();
  for (const r of roster) {
    if (nos.has(r.no)) errors.push(`رقم مكرر ${r.no}`);
    nos.add(r.no);
    if (nameTokens(r.name).length !== 3) errors.push(`الاسم ليس ثلاثياً: ${r.no} ${r.name}`);
  }
  for (const r of roster) {
    if (r.fatherNo === null) continue;
    if (!nos.has(r.fatherNo)) errors.push(`أب غير موجود ${r.no} ← ${r.fatherNo}`);
    const seen = new Set<number>();
    let cur: RosterEntry | undefined = r;
    while (cur && cur.fatherNo !== null) {
      if (seen.has(cur.no)) { errors.push(`حلقة في النسب عند ${r.no}`); break; }
      seen.add(cur.no);
      cur = roster.find((x) => x.no === cur!.fatherNo);
    }
  }
  return errors;
}
