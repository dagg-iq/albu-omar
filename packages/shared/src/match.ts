import { editDistance, nameTokens, wordSimilarity } from './arabic';
import type { IdCardFields, RosterEntry } from './types';

/**
 * مطابقة الأسماء: الاسم الذي يكتبه الشخص ↔ الاسم المقروء من الهوية ↔ قائمة البالغين.
 * المقارنة على الاسم الثلاثي (الاسم، الأب، الجد) بعد التوحيد (arabic.ts).
 */
export type MatchLevel = 'exact' | 'strong' | 'weak' | 'none';

export interface TripleComparison {
  level: MatchLevel;
  /** ٠–١ */
  score: number;
  /** تشابه كل كلمة: الاسم، الأب، الجد */
  words: [number, number, number];
}

const WEIGHTS = [0.4, 0.35, 0.25] as const;

/** خطأ واحد في كلمة قصيرة، أو خطآن في كلمة من ٦ أحرف فأكثر */
function nearWord(a: string, b: string): boolean {
  const d = editDistance(a, b);
  return d <= ([...a].length >= 6 && [...b].length >= 6 ? 2 : 1);
}

export function compareTriples(a: string | string[], b: string | string[]): TripleComparison {
  const A = (Array.isArray(a) ? a : nameTokens(a)).slice(0, 3);
  const B = (Array.isArray(b) ? b : nameTokens(b)).slice(0, 3);
  const words = [0, 1, 2].map((i) => (A[i] && B[i] ? wordSimilarity(A[i]!, B[i]!) : 0)) as [number, number, number];
  const score = Math.round((words[0] * WEIGHTS[0] + words[1] * WEIGHTS[1] + words[2] * WEIGHTS[2]) * 1000) / 1000;
  if (A.length < 3 || B.length < 3) return { level: score >= 0.75 ? 'weak' : 'none', score, words };
  const exactCount = words.filter((w) => w === 1).length;
  if (exactCount === 3) return { level: 'exact', score, words };
  if (exactCount === 2) {
    const i = words.findIndex((w) => w !== 1);
    if (nearWord(A[i]!, B[i]!)) return { level: 'strong', score, words };
  }
  return { level: score >= 0.75 ? 'weak' : 'none', score, words };
}

export interface MatchCandidate {
  no: number;
  name: string;
  level: MatchLevel;
  score: number;
}

const RANK: Record<MatchLevel, number> = { exact: 3, strong: 2, weak: 1, none: 0 };

/** أقرب أسماء القائمة لاسم معيّن، الأفضل أولاً (بلا «none») */
export function findMatches(name: string, roster: readonly RosterEntry[], limit = 5): MatchCandidate[] {
  const tokens = nameTokens(name);
  return roster
    .map((r) => {
      const c = compareTriples(tokens, r.name);
      return { no: r.no, name: r.name, level: c.level, score: c.score };
    })
    .filter((c) => c.level !== 'none')
    .sort((x, y) => RANK[y.level] - RANK[x.level] || y.score - x.score || x.no - y.no)
    .slice(0, limit);
}

export type VerifyReason =
  | 'typed_incomplete' // الاسم المكتوب ليس ثلاثياً
  | 'card_unreadable' // لم تُقرأ الهوية: يراجعها المسؤول بنفسه
  | 'typed_card_mismatch' // الاسم المكتوب يختلف عن الهوية
  | 'typed_card_minor_diff' // فرق حرف واحد بين المكتوب والهوية
  | 'roster_fuzzy' // في القائمة اسم قريب لا مطابق
  | 'ambiguous' // أكثر من اسم مطابق في القائمة
  | 'already_claimed' // هذا الاسم سجّل به شخص آخر
  | 'not_in_roster'; // ليس ضمن قائمة البالغين

export interface VerifyResult {
  /** approve: مطابق تماماً (يُقبل تلقائياً إن فُعِّل ذلك) · review: لمسؤول · reject: يُرفض مع السبب */
  decision: 'approve' | 'review' | 'reject';
  memberNo: number | null;
  reasons: VerifyReason[];
  candidates: MatchCandidate[];
}

export interface VerifyInput {
  typedName: string;
  card: IdCardFields | null;
  roster: readonly RosterEntry[];
  /** أرقام القائمة التي سجّل بها أصحابها مسبقاً */
  claimed?: ReadonlySet<number>;
}

/** قرار التسجيل: هل الاسم المكتوب = الهوية، وهل صاحب الهوية ضمن البالغين؟ */
export function verifyRegistration({ typedName, card, roster, claimed = new Set() }: VerifyInput): VerifyResult {
  const typed = nameTokens(typedName);
  if (typed.length < 3) return { decision: 'reject', memberNo: null, reasons: ['typed_incomplete'], candidates: [] };

  const cardTokens = card ? nameTokens(`${card.first} ${card.father} ${card.grandfather}`) : [];
  if (cardTokens.length < 3) {
    // الهوية غير مقروءة: لا نقرر آلياً أبداً، لكن نقترح على المسؤول أقرب الأسماء للمكتوب
    const candidates = findMatches(typedName, roster);
    return { decision: 'review', memberNo: candidates[0]?.no ?? null, reasons: ['card_unreadable'], candidates };
  }

  const reasons: VerifyReason[] = [];
  const typedVsCard = compareTriples(typed, cardTokens);
  if (typedVsCard.level === 'none' || typedVsCard.level === 'weak') {
    return { decision: 'reject', memberNo: null, reasons: ['typed_card_mismatch'], candidates: [] };
  }
  if (typedVsCard.level === 'strong') reasons.push('typed_card_minor_diff');

  // الهوية هي المرجع (لا المكتوب)
  const candidates = findMatches(cardTokens.join(' '), roster);
  const best = candidates[0];
  if (!best || best.level === 'weak') return { decision: 'reject', memberNo: null, reasons: [...reasons, 'not_in_roster'], candidates };

  if (candidates.filter((c) => c.level === best.level && c.score === best.score).length > 1) reasons.push('ambiguous');
  if (best.level === 'strong') reasons.push('roster_fuzzy');
  if (claimed.has(best.no)) reasons.push('already_claimed');

  return { decision: reasons.length ? 'review' : 'approve', memberNo: best.no, reasons, candidates };
}

/** نص عربي لكل سبب (للتطبيق ولوحة التحكم) */
export const VERIFY_REASON_TEXT: Record<VerifyReason, string> = {
  typed_incomplete: 'اكتب اسمك الثلاثي كاملاً (الاسم والأب والجد).',
  card_unreadable: 'تعذّرت قراءة الهوية آلياً، سيراجعها المسؤول.',
  typed_card_mismatch: 'الاسم المكتوب لا يطابق الاسم في الهوية.',
  typed_card_minor_diff: 'يوجد فرق بسيط بين الاسم المكتوب والهوية.',
  roster_fuzzy: 'الاسم قريب من اسم في القائمة لكنه غير مطابق تماماً.',
  ambiguous: 'يوجد أكثر من اسم مطابق في القائمة.',
  already_claimed: 'هذا الاسم مسجَّل مسبقاً بحساب آخر.',
  not_in_roster: 'الاسم غير موجود ضمن قائمة البالغين.',
};
