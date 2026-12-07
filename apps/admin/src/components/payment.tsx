import {
  amountInWords, arDigits, BRANCHES, formatIQD, PAYMENT_METHOD_TEXT, parseAmount, type PaymentMethod, type PaymentRow, type Profile,
} from '@albuomar/shared';
import { useMemo, useState } from 'react';
import { backend } from '../lib/backend';
import { useQuery } from '../lib/hooks';
import { fmtDate, fmtTime } from '../lib/format';
import { oldestOpenEvent, type Ledger } from '../lib/ledger';
import { Icon } from './icons';
import { MemberPicker } from './MemberPicker';
import { PaperHead, printDoc } from './print';
import { Btn, Field, Modal, Money, Segmented, useAction } from './ui';

/** أسماء الحسابات (للمستلم والفاعل) */
export function useProfiles() {
  return useQuery(() => backend.listProfiles(), [], ['profiles']);
}
export type Namer = (id: string | null | undefined) => string;
export function profileNamer(list: readonly Profile[] | undefined) {
  const map = new Map((list ?? []).map((p) => [p.id, p.displayName]));
  return (id: string | null | undefined): string => (!id ? '—' : id === 'system' ? 'النظام' : map.get(id) ?? (list ? 'حساب محذوف' : '…'));
}

const GENERAL = '__general__';

/**
 * تسجيل دفعة: الفرد ← المناسبة (الافتراضي: أقدم ما عليه) ← المبلغ (مقترح = المتبقي) ← الطريقة ← حفظ.
 */
export function PaymentForm({ ledger, initialMember = null, initialEvent = null, onDone, compact }: {
  ledger: Ledger;
  initialMember?: number | null;
  initialEvent?: string | null;
  onDone: (row: PaymentRow) => void;
  compact?: boolean;
}) {
  const [memberId, setMemberId] = useState<number | null>(initialMember);
  const [eventId, setEventId] = useState<string>(initialEvent ?? (initialMember ? oldestOpenEvent(ledger, initialMember) ?? GENERAL : GENERAL));
  const [amountText, setAmountText] = useState('');
  const [touchedAmount, setTouchedAmount] = useState(false);
  const [method, setMethod] = useState<PaymentMethod>('cash');
  const [note, setNote] = useState('');
  const [tried, setTried] = useState(false);
  const { busy, run } = useAction();
  const [clientId, setClientId] = useState(() => crypto.randomUUID());

  const st = memberId !== null ? ledger.statements.get(memberId) : undefined;
  const lines = useMemo(() => (st?.lines ?? [])
    .filter((l) => l.due > 0 && ledger.eventById.get(l.eventId)?.status !== 'cancelled')
    .sort((a, b) => Number(b.remaining > 0) - Number(a.remaining > 0)), [st, ledger]);
  const line = lines.find((l) => l.eventId === eventId);
  const suggested = eventId === GENERAL ? st?.outstanding ?? 0 : line?.remaining ?? 0;
  const amount = touchedAmount ? parseAmount(amountText) : suggested || null;
  const shownAmount = touchedAmount ? amountText : suggested ? String(suggested) : '';
  const amountError = !amount || amount <= 0 ? 'اكتب مبلغاً صحيحاً بالدينار (مثل ١٠٠٠٠ أو «١٠ ألف»)' : null;
  const over = amount && eventId !== GENERAL && line ? amount - line.remaining : 0;

  const chooseMember = (id: number | null) => {
    setMemberId(id);
    setTouchedAmount(false);
    setAmountText('');
    setEventId(id !== null ? oldestOpenEvent(ledger, id) ?? GENERAL : GENERAL);
  };

  const save = async () => {
    setTried(true);
    if (memberId === null || amountError || !amount) return;
    const row = await run(() => backend.recordPayment({
      memberId, eventId: eventId === GENERAL ? null : eventId, amount, method, note: note.trim() || null, clientId,
    }), 'سُجّلت الدفعة');
    if (row) {
      setClientId(crypto.randomUUID());
      onDone(row);
    }
  };

  return (
    <div className={`pay-form${compact ? ' compact' : ''}`}>
      <Field label="الفرد" error={tried && memberId === null ? 'اختر الفرد' : null}>
        <MemberPicker members={ledger.members.filter((m) => m.status !== 'inactive' || m.id === memberId)} value={memberId} onChange={chooseMember}
          autoFocus={!initialMember} invalid={tried && memberId === null}
          describe={(m) => {
            const o = ledger.statements.get(m.id)?.outstanding ?? 0;
            return o ? <>عليه <Money n={o} /></> : 'لا شيء عليه';
          }} />
      </Field>

      {memberId !== null && st ? (
        <div className="pay-summary">
          <div><span className="dim small">المتبقي عليه</span><b><Money n={st.outstanding} /></b></div>
          {st.credit ? <div><span className="dim small">رصيد له</span><b className="ok-text"><Money n={st.credit} /></b></div> : null}
          <div><span className="dim small">مجموع ما دفع</span><b><Money n={st.totalPaid} /></b></div>
        </div>
      ) : null}

      <Field label="المناسبة" hint={eventId === GENERAL ? 'الدفعة العامة تسدد أقدم المستحقات أولاً، والزائد يبقى رصيداً له.' : undefined}>
        <select className="input" value={eventId} onChange={(e) => { setEventId(e.target.value); setTouchedAmount(false); }} disabled={memberId === null}>
          {lines.map((l) => (
            <option key={l.eventId} value={l.eventId}>
              {ledger.eventById.get(l.eventId)?.title} — {l.remaining ? `المتبقي ${formatIQD(l.remaining)}` : 'واصل'}
            </option>
          ))}
          <option value={GENERAL}>دفعة عامة (تسدد الأقدم)</option>
        </select>
      </Field>

      <div className="form two">
        <Field label="المبلغ المستلم" error={tried ? amountError : null}
          hint={amount ? <span className="words">{amountInWords(amount)}</span> : 'يُقبل: ١٠٠٠٠، ١٠٬٠٠٠، ١٠ ألف، ١٫٥ مليون'}>
          <input className="input num-input" inputMode="numeric" value={shownAmount} dir="auto"
            onChange={(e) => { setTouchedAmount(true); setAmountText(e.target.value); }} aria-invalid={tried && !!amountError} />
        </Field>
        <Field label="طريقة الدفع">
          <Segmented label="طريقة الدفع" value={method} onChange={setMethod}
            options={(Object.keys(PAYMENT_METHOD_TEXT) as PaymentMethod[]).map((k) => ({ key: k, label: PAYMENT_METHOD_TEXT[k] }))} />
        </Field>
      </div>
      {over > 0 ? (
        <p className="note warn"><Icon name="alert" size={18} /> المبلغ أكبر من المتبقي بـ <Money n={over} />: الزائد يصير رصيداً له ويسدد أقدم مستحق آخر.</p>
      ) : null}
      <Field label="ملاحظة (اختيارية)">
        <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="مثلاً: سلّمها أخوه نيابة عنه" />
      </Field>
      <div className="row end">
        <Btn className="primary lg" icon="check" busy={busy} onClick={save}>حفظ الدفعة{amount ? <> — <Money n={amount} /></> : null}</Btn>
      </div>
    </div>
  );
}

/** نافذة تسجيل دفعة، ثم عرض الوصل */
export function RecordPaymentModal({ ledger, memberId = null, eventId = null, onClose }: { ledger: Ledger; memberId?: number | null; eventId?: string | null; onClose: () => void }) {
  const [row, setRow] = useState<PaymentRow | null>(null);
  if (row) return <ReceiptModal payment={row} ledger={ledger} onClose={onClose} />;
  return (
    <Modal title="تسجيل دفعة" onClose={onClose}>
      <PaymentForm ledger={ledger} initialMember={memberId} initialEvent={eventId} onDone={setRow} compact />
    </Modal>
  );
}

export interface ReceiptData {
  payment: PaymentRow;
  memberName: string;
  memberNo: number;
  branch: string;
  eventTitle: string | null;
  receiver: string;
  reversed: boolean;
}

/** الوصل الرقمي — نفس الشكل على الشاشة وفي الطباعة */
export function Receipt({ d }: { d: ReceiptData }) {
  const p = d.payment;
  return (
    <div className={`receipt${p.reversesId || d.reversed ? ' void' : ''}`}>
      <PaperHead title={p.reversesId ? 'قيد عكسي' : 'وصل استلام'} sub={<>رقم الوصل <bdi className="num">{arDigits(p.receiptNo)}</bdi></>} />
      {p.reversesId || d.reversed ? <div className="receipt-stamp">{p.reversesId ? 'قيد عكسي — يلغي دفعة سابقة' : 'ملغى بقيد عكسي'}</div> : null}
      <dl className="receipt-grid">
        <div><dt>رقم الوصل</dt><dd><bdi className="num">{arDigits(p.receiptNo)}</bdi></dd></div>
        <div><dt>التاريخ</dt><dd>{fmtDate(p.createdAt)} — <bdi className="num">{fmtTime(p.createdAt)}</bdi></dd></div>
        <div className="span"><dt>استلمنا من</dt><dd><b>{d.memberName}</b> <span className="dim">(رقم <bdi>{arDigits(d.memberNo)}</bdi> · {d.branch})</span></dd></div>
        <div className="span"><dt>عن</dt><dd>{d.eventTitle ? `مناسبة «${d.eventTitle}»` : 'دفعة عامة (تسدد أقدم المستحقات)'}</dd></div>
        <div className="span amount"><dt>المبلغ</dt><dd><b className="receipt-amount"><Money n={p.amount} /></b><span className="receipt-words">{amountInWords(p.amount)}</span></dd></div>
        <div><dt>طريقة الدفع</dt><dd>{PAYMENT_METHOD_TEXT[p.method]}</dd></div>
        <div><dt>المستلم</dt><dd>{d.receiver}</dd></div>
        {p.note ? <div className="span"><dt>{p.reversesId ? 'سبب الإلغاء' : 'ملاحظة'}</dt><dd>{p.note}</dd></div> : null}
      </dl>
      <div className="receipt-foot">
        <span>جزاكم الله خيراً</span>
        <span className="sign">التوقيع: ................................</span>
      </div>
    </div>
  );
}

export function receiptData(payment: PaymentRow, ledger: Ledger, name: (id: string) => string): ReceiptData {
  const m = ledger.memberById.get(payment.memberId);
  return {
    payment,
    memberName: m?.fullName ?? `فرد ${payment.memberId}`,
    memberNo: payment.memberId,
    branch: m ? BRANCHES[m.branch].short : '',
    eventTitle: payment.eventId ? ledger.eventById.get(payment.eventId)?.title ?? null : null,
    receiver: name(payment.receivedBy),
    reversed: ledger.reversedIds.has(payment.id),
  };
}

export function ReceiptModal({ payment, ledger, onClose }: { payment: PaymentRow; ledger: Ledger; onClose: () => void }) {
  const profiles = useProfiles();
  const name = profileNamer(profiles.data);
  const d = receiptData(payment, ledger, name);
  const print = () => printDoc(<div className="paper receipt-paper"><Receipt d={d} /></div>, `وصل ${payment.receiptNo}`);
  return (
    <Modal title={`الوصل رقم ${arDigits(payment.receiptNo)}`} onClose={onClose}
      footer={<><Btn className="primary" icon="print" onClick={print}>طباعة الوصل</Btn><Btn onClick={onClose}>تم</Btn></>}>
      <div className="paper-preview"><Receipt d={d} /></div>
    </Modal>
  );
}
