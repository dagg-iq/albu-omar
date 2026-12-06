import type { Participant } from './types';

/**
 * توزيع مبلغ (عزاء، دية، زواج، فصل…) على الأفراد. حساب صحيح تماماً بأعداد صحيحة (BigInt عند الحاجة):
 * لا كسور عائمة، ولا دينار يضيع أو يزيد دون أن يُذكر.
 *
 * - perPerson: «على كل فرد ١٠٬٠٠٠» ← الحصة = المبلغ × الوزن (مقرّبة للأعلى لأقرب فئة).
 * - total / exact: «المجموع ٥ ملايين» ← يُقسم بالضبط، والفئات الزائدة تُعطى بطريقة أكبر الباقي (هاميلتون)،
 *   والتعادل لمن ترتيبه أسبق. مجموع الحصص = المبلغ دائماً.
 * - total / roundUp: كل حصة تُقرَّب للأعلى لأقرب فئة، والفائض يُذكر (يذهب للصندوق مثلاً).
 *
 * الوزن: ١ حصة كاملة، ٠٫٥ نصف حصة، ٢ حصتان، ٠ معفى. يُقبل حتى منزلتين عشريتين.
 */
export class DuesError extends Error {
  constructor(public code: 'bad_amount' | 'bad_step' | 'bad_weight' | 'no_payers' | 'duplicate' | 'not_multiple', message: string) {
    super(message);
    this.name = 'DuesError';
  }
}

export interface Allocation {
  /** الحصة لكل مشارك بنفس ترتيب الإدخال (المعفى ٠) */
  shares: { id: number; amount: number }[];
  /** مجموع الحصص */
  total: number;
  /** المجموع − المطلوب (≥ ٠). في exact = ٠ دائماً */
  surplus: number;
  /** عدد الدافعين (الوزن > ٠) */
  payers: number;
}

export type AllocationRequest =
  | { mode: 'perPerson'; amount: number; step?: number; participants: readonly Participant[] }
  | { mode: 'total'; amount: number; method: 'exact' | 'roundUp'; step?: number; participants: readonly Participant[] };

const SCALE = 100n; // الأوزان بمنزلتين عشريتين

function weightUnits(w: number | undefined): bigint {
  const x = w ?? 1;
  if (!Number.isFinite(x) || x < 0 || x > 100) throw new DuesError('bad_weight', `وزن غير صالح: ${w}`);
  const scaled = Math.round(x * 100);
  if (Math.abs(scaled - x * 100) > 1e-6) throw new DuesError('bad_weight', `الوزن يقبل منزلتين عشريتين فقط: ${w}`);
  return BigInt(scaled);
}

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

export function allocate(req: AllocationRequest): Allocation {
  const step = req.step ?? 250;
  if (!Number.isSafeInteger(step) || step <= 0) throw new DuesError('bad_step', `فئة التقريب غير صالحة: ${step}`);
  if (!Number.isSafeInteger(req.amount) || req.amount <= 0) throw new DuesError('bad_amount', `المبلغ يجب أن يكون عدداً صحيحاً موجباً: ${req.amount}`);
  const seen = new Set<number>();
  for (const p of req.participants) {
    if (seen.has(p.id)) throw new DuesError('duplicate', `مشارك مكرر: ${p.id}`);
    seen.add(p.id);
  }
  const w = req.participants.map((p) => weightUnits(p.weight));
  const W = w.reduce((a, b) => a + b, 0n);
  const payers = w.filter((x) => x > 0n).length;
  if (!payers) throw new DuesError('no_payers', 'لا يوجد أي دافع (الكل معفى)');

  const S = BigInt(step);
  const A = BigInt(req.amount);
  let amounts: bigint[];

  if (req.mode === 'perPerson') {
    amounts = w.map((wi) => ceilDiv(A * wi, SCALE * S) * S);
  } else if (req.method === 'roundUp') {
    amounts = w.map((wi) => (wi === 0n ? 0n : ceilDiv(A * wi, W * S) * S));
  } else {
    if (A % S !== 0n) throw new DuesError('not_multiple', `المبلغ ${req.amount} ليس من مضاعفات ${step}`);
    const units = A / S;
    const floors = w.map((wi) => (units * wi) / W);
    const rema = w.map((wi) => (units * wi) % W);
    let left = units - floors.reduce((a, b) => a + b, 0n);
    const order = w.map((_, i) => i).filter((i) => w[i]! > 0n).sort((i, j) => (rema[j]! > rema[i]! ? 1 : rema[j]! < rema[i]! ? -1 : i - j));
    for (const i of order) {
      if (left <= 0n) break;
      floors[i]! += 1n;
      left -= 1n;
    }
    amounts = floors.map((u) => u * S);
  }

  const total = amounts.reduce((a, b) => a + b, 0n);
  if (total > BigInt(Number.MAX_SAFE_INTEGER)) throw new DuesError('bad_amount', 'المبلغ كبير جداً');
  const required = req.mode === 'total' ? A : total;
  return {
    shares: req.participants.map((p, i) => ({ id: p.id, amount: Number(amounts[i]) })),
    total: Number(total),
    surplus: Number(total - required),
    payers,
  };
}

/** أصغر فئة نقدية متداولة في العراق، ومقترحات التقريب */
export const ROUNDING_STEPS = [250, 500, 1000, 5000] as const;
