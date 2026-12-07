import {
  ACCOUNT_STATUS_TEXT, arDigits, BRANCHES, lineage, MEMBER_STATUS_TEXT, ROLE_TEXT, type BranchKey, type Member, type MemberStatus, type PaymentRow, type Profile,
} from '@albuomar/shared';
import { useState } from 'react';
import { backend } from '../lib/backend';
import { fmtAgo, fmtDate, fmtDateTime } from '../lib/format';
import { dueKey, type Ledger } from '../lib/ledger';
import { askConfirm } from './dialog';
import { Icon } from './icons';
import { MemberPicker } from './MemberPicker';
import { RecordPaymentModal, ReceiptModal } from './payment';
import { PaperHead, printDoc } from './print';
import { Btn, Drawer, Empty, Field, Money, Pill, StatusChip, useAction } from './ui';

export const WEIGHTS = [0, 0.25, 0.5, 1, 1.5, 2, 3];
export const weightText = (w: number) =>
  w === 0 ? 'معفى (٠)' : w === 1 ? 'حصة كاملة (١)' : w === 0.5 ? 'نصف حصة (٠٫٥)' : w === 2 ? 'حصتان (٢)' : `${arDigits(String(w))} حصة`;

export function MemberDrawer({ ledger, memberId, profiles, onClose }: { ledger: Ledger; memberId: number; profiles: Profile[]; onClose: () => void }) {
  const m = ledger.memberById.get(memberId);
  const [editing, setEditing] = useState(false);
  const [paying, setPaying] = useState(false);
  const [receipt, setReceipt] = useState<PaymentRow | null>(null);
  if (!m) return null;
  const st = ledger.statements.get(m.id);
  const account = profiles.find((p) => p.memberId === m.id && p.status !== 'rejected');
  const father = m.fatherId ? ledger.memberById.get(m.fatherId) : null;
  const children = ledger.members.filter((x) => x.fatherId === m.id);
  const payments = ledger.payments.filter((p) => p.memberId === m.id);
  let fullLineage = m.fullName;
  try { fullLineage = lineage(ledger.roster, m.id); } catch { /* فرد بلا نسب معروف */ }

  const printStatement = () => printDoc(<StatementPaper ledger={ledger} member={m} />, `كشف حساب ${m.fullName}`);

  return (
    <>
      <Drawer title={m.fullName} onClose={onClose}
        sub={<>رقم <bdi>{arDigits(m.id)}</bdi> · {BRANCHES[m.branch].title}</>}
        footer={<>
          <Btn className="primary" icon="payments" onClick={() => setPaying(true)} disabled={m.status === 'inactive'}>تسجيل دفعة</Btn>
          <Btn icon="print" onClick={printStatement}>طباعة كشف الحساب</Btn>
          <Btn icon="edit" onClick={() => setEditing((x) => !x)} aria-expanded={editing}>{editing ? 'إخفاء التعديل' : 'تعديل البيانات'}</Btn>
        </>}>
        <div className="row tight" style={{ flexWrap: 'wrap' }}>
          {m.status !== 'active' ? <Pill tone={m.status === 'deceased' ? 'muted' : 'bad'}>{MEMBER_STATUS_TEXT[m.status]}</Pill> : <Pill tone="ok">فعّال</Pill>}
          {m.defaultWeight !== 1 ? <Pill tone="gold">{weightText(m.defaultWeight)} افتراضياً</Pill> : null}
          {account ? <Pill tone="accent">مسجّل في التطبيق</Pill> : <Pill>غير مسجّل</Pill>}
        </div>

        {editing ? <EditMember ledger={ledger} member={m} onDone={() => setEditing(false)} /> : null}

        <section className="card">
          <dl className="kv">
            <dt>النسب</dt><dd>{fullLineage}</dd>
            <dt>الأب</dt><dd>{father ? `${father.fullName} (${arDigits(father.id)})` : 'غير موجود في القائمة'}</dd>
            {children.length ? <><dt>الأبناء</dt><dd>{children.map((c) => c.fullName.split(' ')[0]).join('، ')}</dd></> : null}
            <dt>الحساب</dt>
            <dd>{account
              ? <>{ROLE_TEXT[account.role]} · {ACCOUNT_STATUS_TEXT[account.status]} · <bdi dir="ltr">{account.phone}</bdi><span className="cell-sub">آخر ظهور {fmtAgo(account.lastSeenAt)}</span></>
              : 'لم يسجّل في التطبيق بعد'}</dd>
            {m.notes ? <><dt>ملاحظات</dt><dd>{m.notes}</dd></> : null}
          </dl>
        </section>

        <section className="stack">
          <h3>كشف الحساب</h3>
          {st ? (
            <div className="mini-stats">
              <div><span>المستحق</span><b><Money n={st.totalDue} /></b></div>
              <div><span>المدفوع</span><b><Money n={st.totalPaid} /></b></div>
              <div><span>المتبقي</span><b className={st.outstanding ? 'bad-text' : 'ok-text'}><Money n={st.outstanding} /></b></div>
              {st.credit ? <div><span>رصيد له</span><b className="ok-text"><Money n={st.credit} /></b></div> : null}
            </div>
          ) : null}
          {st?.lines.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>المناسبة</th><th className="n">الحصة</th><th className="n">المدفوع</th><th className="n">المتبقي</th><th>الحالة</th></tr></thead>
                <tbody>
                  {[...st.lines].reverse().map((ln) => {
                    const e = ledger.eventById.get(ln.eventId);
                    const d = ledger.dueByKey.get(dueKey(ln.eventId, m.id));
                    return (
                      <tr key={ln.eventId}>
                        <td>{e?.title}{d?.exemptReason || (d && d.weight !== 1) ? <span className="cell-sub">{d.exemptReason ?? weightText(d.weight)}</span> : null}</td>
                        <td className="n"><Money n={ln.due} /></td>
                        <td className="n"><Money n={ln.paid} /></td>
                        <td className="n">{ln.remaining ? <b className="bad-text"><Money n={ln.remaining} /></b> : '—'}</td>
                        <td><StatusChip status={ln.status} /></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <Empty icon="events" title="لا مستحقات عليه" />}
        </section>

        <section className="stack">
          <h3>الدفعات والوصولات</h3>
          {payments.length ? (
            <div className="table-wrap">
              <table>
                <thead><tr><th>الوصل</th><th>التاريخ</th><th>المناسبة</th><th className="n">المبلغ</th><th /></tr></thead>
                <tbody>
                  {payments.map((p) => {
                    const struck = !!p.reversesId || ledger.reversedIds.has(p.id);
                    return (
                      <tr key={p.id} className={struck ? 'struck' : ''}>
                        <td className="mono-no"><bdi>{arDigits(p.receiptNo)}</bdi></td>
                        <td className="small">{fmtDate(p.createdAt)}</td>
                        <td className="small">{p.reversesId ? <Pill tone="bad">قيد عكسي</Pill> : p.eventId ? ledger.eventById.get(p.eventId)?.title : 'دفعة عامة'}</td>
                        <td className="n amt">{p.reversesId ? '−' : ''}<Money n={p.amount} /></td>
                        <td className="actions"><button className="btn sm ghost" onClick={() => setReceipt(p)}><Icon name="receipt" size={16} />الوصل</button></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : <Empty icon="receipt" title="لا دفعات مسجّلة" />}
        </section>
      </Drawer>
      {paying ? <RecordPaymentModal ledger={ledger} memberId={m.id} onClose={() => setPaying(false)} /> : null}
      {receipt ? <ReceiptModal payment={receipt} ledger={ledger} onClose={() => setReceipt(null)} /> : null}
    </>
  );
}

function EditMember({ ledger, member, onDone }: { ledger: Ledger; member: Member; onDone: () => void }) {
  const [fullName, setFullName] = useState(member.fullName);
  const [fatherId, setFatherId] = useState<number | null>(member.fatherId);
  const [branch, setBranch] = useState<BranchKey>(member.branch);
  const [weight, setWeight] = useState(member.defaultWeight);
  const [status, setStatus] = useState<MemberStatus>(member.status);
  const [notes, setNotes] = useState(member.notes ?? '');
  const { busy, run } = useAction();

  const save = async () => {
    if (status !== member.status && status !== 'active') {
      const ok = await askConfirm(status === 'deceased' ? `تسجيل وفاة ${member.fullName}؟` : `إيقاف ${member.fullName}؟`, {
        detail: 'لن يدخل في المناسبات الجديدة، ويبقى اسمه وكشفه في السجل. يمكن التراجع لاحقاً.', ok: 'نعم، احفظ', danger: true,
      });
      if (!ok) return;
    }
    const r = await run(() => backend.updateMember(member.id, {
      fullName, fatherId, branch, defaultWeight: weight, status, notes: notes.trim() || null,
    }), 'حُفظت التعديلات');
    if (r) onDone();
  };

  return (
    <section className="card stack" aria-label="تعديل البيانات">
      <div className="form two">
        <Field label="الاسم الثلاثي"><input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} /></Field>
        <Field label="الفرع">
          <select className="input" value={branch} onChange={(e) => setBranch(e.target.value as BranchKey)}>
            {(Object.keys(BRANCHES) as BranchKey[]).map((b) => <option key={b} value={b}>{BRANCHES[b].title}</option>)}
          </select>
        </Field>
        <Field label="الأب" wide>
          <MemberPicker members={ledger.members.filter((x) => x.id !== member.id)} value={fatherId} label="الأب"
            onChange={(id) => { setFatherId(id); const f = id ? ledger.memberById.get(id) : null; if (f) setBranch(f.branch); }} placeholder="ابحث عن الأب (اتركه فارغاً إن لم يكن في القائمة)" />
        </Field>
        <Field label="الوزن الافتراضي في المناسبات" hint="٠ = معفى دائماً (سفر، عجز…)">
          <select className="input" value={weight} onChange={(e) => setWeight(Number(e.target.value))}>
            {WEIGHTS.map((w) => <option key={w} value={w}>{weightText(w)}</option>)}
          </select>
        </Field>
        <Field label="الحالة">
          <select className="input" value={status} onChange={(e) => setStatus(e.target.value as MemberStatus)}>
            {(Object.keys(MEMBER_STATUS_TEXT) as MemberStatus[]).map((s) => <option key={s} value={s}>{MEMBER_STATUS_TEXT[s]}</option>)}
          </select>
        </Field>
        <Field label="ملاحظات المسؤول" hint="لا تظهر للفرد" wide>
          <textarea className="input" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
      <div className="row">
        <Btn className="primary" icon="check" busy={busy} onClick={save}>حفظ</Btn>
        <Btn onClick={onDone}>إلغاء</Btn>
      </div>
    </section>
  );
}

/** كشف حساب فرد للطباعة */
function StatementPaper({ ledger, member }: { ledger: Ledger; member: Member }) {
  const st = ledger.statements.get(member.id);
  const lines = st?.lines ?? [];
  return (
    <div className="paper">
      <PaperHead title={`كشف حساب: ${member.fullName}`} sub={<>رقم <bdi>{arDigits(member.id)}</bdi> · {BRANCHES[member.branch].title}</>} />
      <table className="paper-table">
        <thead><tr><th>ت</th><th>المناسبة</th><th>الحصة</th><th>المدفوع</th><th>المتبقي</th><th>الملاحظات</th></tr></thead>
        <tbody>
          {lines.map((ln, i) => (
            <tr key={ln.eventId}>
              <td className="t">{arDigits(i + 1)}</td>
              <td>{ledger.eventById.get(ln.eventId)?.title}</td>
              <td className="amt"><Money n={ln.due} /></td>
              <td className="amt"><Money n={ln.paid} /></td>
              <td className="amt">{ln.remaining ? <Money n={ln.remaining} /> : '—'}</td>
              <td>{ln.status === 'paid' ? 'واصل' : ln.status === 'exempt' ? 'معفى' : ln.status === 'partial' ? 'دفع جزءاً' : ''}</td>
            </tr>
          ))}
        </tbody>
        <tfoot><tr><td colSpan={2}>المجموع</td><td className="amt"><Money n={st?.totalDue ?? 0} /></td><td className="amt"><Money n={st?.totalPaid ?? 0} /></td><td className="amt"><Money n={st?.outstanding ?? 0} /></td><td>{st?.credit ? <>رصيد له <Money n={st.credit} /></> : ''}</td></tr></tfoot>
      </table>
      <div className="paper-sum"><span>طُبع في {fmtDateTime(new Date().toISOString())}</span></div>
    </div>
  );
}
