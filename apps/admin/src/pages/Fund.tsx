import { amountInWords, arDigits, parseAmount } from '@albuomar/shared';
import { useState } from 'react';
import { profileNamer, useProfiles } from '../components/payment';
import { Btn, Empty, ErrorBox, Field, Loading, Modal, Money, PageHead, Stat, useAction } from '../components/ui';
import { backend } from '../lib/backend';
import { fmtDate } from '../lib/format';
import { useQuery } from '../lib/hooks';
import { useLedger, type Ledger } from '../lib/ledger';

export default function Fund() {
  const q = useQuery(async () => {
    const [fund, expenses] = await Promise.all([backend.fund(), backend.listExpenses()]);
    return { fund, expenses };
  }, [], ['payments', 'expenses']);
  const ledger = useLedger();
  const profiles = useProfiles();
  const [adding, setAdding] = useState(false);

  const err = q.error ?? ledger.error ?? profiles.error;
  if (err) return <><PageHead title="الصندوق" /><ErrorBox error={err} onRetry={() => void q.reload()} /></>;
  if (!q.data || !ledger.data || !profiles.data) return <><PageHead title="الصندوق" /><Loading /></>;
  const { fund, expenses } = q.data;
  const l = ledger.data;
  const name = profileNamer(profiles.data);
  // الوارد لكل مناسبة: ما حُصّل لها (حسب قواعد الكشف) + المصروف عليها
  const perEvent = l.events.filter((e) => l.summaries.has(e.id)).map((e) => ({
    e, collected: l.summaries.get(e.id)!.collected, spent: expenses.filter((x) => x.eventId === e.id).reduce((a, x) => a + x.amount, 0),
  }));
  const credits = [...l.statements.values()].reduce((a, s) => a + s.credit, 0);

  return (
    <>
      <PageHead title="صندوق العشيرة" sub="الوارد = كل الدفعات الفعّالة (بلا الملغاة). الصادر = المصروفات المسجّلة.">
        <Btn className="primary" icon="plus" onClick={() => setAdding(true)}>تسجيل مصروف</Btn>
      </PageHead>
      <div className="grid">
        <Stat label="الرصيد" tone="hero" icon="fund" value={<Money n={fund.balance} />} hint="ما في الصندوق الآن" />
        <Stat label="الوارد" icon="download" value={<Money n={fund.income} />} hint="مجموع الدفعات" />
        <Stat label="الصادر" icon="payments" value={<Money n={fund.expenses} />} hint={expenses.length ? `${arDigits(expenses.length)} مصروفاً` : 'لا مصروفات'} />
        <Stat label="أرصدة دائنة للأفراد" icon="members" value={<Money n={credits} />} hint="دفعوا أكثر مما عليهم (تسدد مستحقاتهم القادمة)" />
      </div>
      <div className="cols">
        <section className="stack">
          <h2>المصروفات</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>التاريخ</th><th>الوصف</th><th>المناسبة</th><th>صرفه</th><th className="n">المبلغ</th></tr></thead>
              <tbody>
                {expenses.map((x) => (
                  <tr key={x.id}>
                    <td className="small">{fmtDate(x.createdAt)}</td>
                    <td>{x.description}</td>
                    <td className="small dim">{x.eventId ? l.eventById.get(x.eventId)?.title : '—'}</td>
                    <td className="small">{name(x.spentBy)}</td>
                    <td className="n"><b><Money n={x.amount} /></b></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!expenses.length ? <Empty icon="fund" title="لا مصروفات مسجّلة" /> : null}
          </div>
        </section>
        <section className="stack">
          <h2>حسب المناسبة</h2>
          <div className="table-wrap">
            <table>
              <thead><tr><th>المناسبة</th><th className="n">المحصّل</th><th className="n">المصروف</th></tr></thead>
              <tbody>
                {perEvent.map((r) => (
                  <tr key={r.e.id}>
                    <td>{r.e.title}</td>
                    <td className="n"><Money n={r.collected} /></td>
                    <td className="n">{r.spent ? <Money n={r.spent} /> : <span className="faint">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      {adding ? <AddExpense ledger={l} onClose={() => setAdding(false)} /> : null}
    </>
  );
}

function AddExpense({ ledger, onClose }: { ledger: Ledger; onClose: () => void }) {
  const [amountText, setAmountText] = useState('');
  const [eventId, setEventId] = useState('');
  const [description, setDescription] = useState('');
  const [tried, setTried] = useState(false);
  const { busy, run } = useAction();
  const amount = parseAmount(amountText);
  const save = async () => {
    setTried(true);
    if (!amount || !description.trim()) return;
    const r = await run(() => backend.addExpense({ amount, eventId: eventId || null, description }), 'سُجّل المصروف');
    if (r) onClose();
  };
  return (
    <Modal title="تسجيل مصروف" size="sm" onClose={onClose}
      footer={<><Btn className="primary" icon="check" busy={busy} onClick={save}>حفظ</Btn><Btn onClick={onClose}>إلغاء</Btn></>}>
      <Field label="المبلغ" error={tried && !amount ? 'اكتب مبلغاً صحيحاً' : null} hint={amount ? <span className="words">{amountInWords(amount)}</span> : undefined}>
        <input className="input num-input" inputMode="numeric" value={amountText} onChange={(e) => setAmountText(e.target.value)} autoFocus />
      </Field>
      <Field label="الوصف" error={tried && !description.trim() ? 'اكتب وصف المصروف' : null}>
        <input className="input" value={description} onChange={(e) => setDescription(e.target.value)} placeholder="مثلاً: مصاريف الفاتحة (طعام وقهوة)" />
      </Field>
      <Field label="المناسبة (اختياري)">
        <select className="input" value={eventId} onChange={(e) => setEventId(e.target.value)}>
          <option value="">— بلا مناسبة —</option>
          {ledger.events.filter((e) => e.status !== 'draft' && e.status !== 'cancelled').map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
        </select>
      </Field>
      <p className="small dim">المرفقات (صور الفواتير) تُضاف عند الربط بقاعدة البيانات.</p>
    </Modal>
  );
}
