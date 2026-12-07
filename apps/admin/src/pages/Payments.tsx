import { arDigits, formatIQD, PAYMENT_METHOD_TEXT, type PaymentClaim, type PaymentMethod, type PaymentRow } from '@albuomar/shared';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { askConfirm, askText } from '../components/dialog';
import { Icon } from '../components/icons';
import { PaymentForm, profileNamer, ReceiptModal, useProfiles, type Namer } from '../components/payment';
import { Btn, Empty, ErrorBox, Loading, Money, PageHead, Pill, Tabs, useAction } from '../components/ui';
import { useMe } from '../lib/auth';
import { backend } from '../lib/backend';
import { fmtAgo, fmtDateTime } from '../lib/format';
import { useDebounced, useQuery } from '../lib/hooks';
import { searchMembers, useLedger, type Ledger } from '../lib/ledger';

type Tab = 'record' | 'list' | 'claims';

export default function Payments() {
  const ledger = useLedger();
  const profiles = useProfiles();
  const claims = useQuery(() => backend.listClaims(), [], ['claims']);
  const [params, setParams] = useSearchParams();
  const tab = (params.get('tab') as Tab | null) ?? 'record';
  const setTab = (t: Tab) => setParams(t === 'record' ? {} : { tab: t }, { replace: true });
  const [receipt, setReceipt] = useState<PaymentRow | null>(null);

  const err = ledger.error ?? profiles.error ?? claims.error;
  if (err) return <><PageHead title="الدفعات" /><ErrorBox error={err} onRetry={() => { void ledger.reload(); void claims.reload(); }} /></>;
  if (!ledger.data || !profiles.data || !claims.data) return <><PageHead title="الدفعات" /><Loading /></>;
  const l = ledger.data;
  const name = profileNamer(profiles.data);
  const pendingClaims = claims.data.filter((c) => c.status === 'pending');

  return (
    <>
      <PageHead title="الدفعات" sub="كل دفعة لها وصل برقم تسلسلي، ولا تُعدّل ولا تُحذف: الخطأ يُصحَّح بقيد عكسي بسبب مكتوب." />
      <Tabs label="أقسام الدفعات" value={tab} onChange={setTab} options={[
        { key: 'record', label: 'تسجيل سريع' },
        { key: 'list', label: 'كل الدفعات' },
        { key: 'claims', label: 'تبليغات «دفعتُ»', count: pendingClaims.length },
      ]} />
      {tab === 'record' ? <RecordTab ledger={l} name={name} onReceipt={setReceipt} /> : null}
      {tab === 'list' ? <ListTab ledger={l} name={name} onReceipt={setReceipt} /> : null}
      {tab === 'claims' ? <ClaimsTab ledger={l} claims={claims.data} name={name} /> : null}
      {receipt ? <ReceiptModal payment={receipt} ledger={l} onClose={() => setReceipt(null)} /> : null}
    </>
  );
}

function RecordTab({ ledger, name, onReceipt }: { ledger: Ledger; name: Namer; onReceipt: (p: PaymentRow) => void }) {
  const me = useMe();
  const [params] = useSearchParams();
  const [n, setN] = useState(0);
  const initial = params.get('member') ? Number(params.get('member')) : null;
  const mine = ledger.payments.filter((p) => p.receivedBy === me.id).slice(0, 6);
  return (
    <div className="cols">
      <section className="card stack">
        <h2>تسجيل دفعة</h2>
        <p className="small dim">ابحث بالاسم ← المناسبة (تلقائياً: أقدم ما عليه) ← المبلغ (مقترح: المتبقي) ← حفظ. يصل للفرد إشعار مع وصل رقمي.</p>
        <PaymentForm key={n} ledger={ledger} initialMember={n === 0 ? initial : null} onDone={(row) => { onReceipt(row); setN((x) => x + 1); }} />
      </section>
      <section className="card">
        <div className="card-head"><h2>آخر ما سجّلتَه</h2></div>
        {mine.length ? (
          <div className="list">
            {mine.map((p) => (
              <div key={p.id} className="list-item">
                <span className="mono-no"><bdi>{arDigits(p.receiptNo)}</bdi></span>
                <div className="grow">
                  <div>{ledger.memberById.get(p.memberId)?.fullName}</div>
                  <div className="small dim">{p.reversesId ? 'قيد عكسي' : p.eventId ? ledger.eventById.get(p.eventId)?.title : 'دفعة عامة'} · {fmtAgo(p.createdAt)}</div>
                </div>
                <b><Money n={p.amount} /></b>
                <button className="icon-btn" onClick={() => onReceipt(p)} aria-label={`الوصل ${p.receiptNo}`}><Icon name="receipt" size={18} /></button>
              </div>
            ))}
          </div>
        ) : <Empty icon="receipt" title="لم تسجّل دفعات بعد">ما تسجّله يظهر هنا. المستلم: {name(me.id)}</Empty>}
      </section>
    </div>
  );
}

function ListTab({ ledger, name, onReceipt }: { ledger: Ledger; name: Namer; onReceipt: (p: PaymentRow) => void }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [eventId, setEventId] = useState('all');
  const [method, setMethod] = useState<PaymentMethod | 'all'>('all');
  const [receiver, setReceiver] = useState('all');
  const [limit, setLimit] = useState(80);
  const { busy, run } = useAction();

  const receivers = [...new Set(ledger.payments.map((p) => p.receivedBy))];
  const byId = new Map(ledger.payments.map((p) => [p.id, p]));
  const rows = useMemo(() => {
    const ok = dq ? new Set(searchMembers(dq, ledger.members).results.map((m) => m.id)) : null;
    return ledger.payments.filter((p) =>
      (!ok || ok.has(p.memberId)) &&
      (eventId === 'all' || (eventId === 'general' ? p.eventId === null : p.eventId === eventId)) &&
      (method === 'all' || p.method === method) &&
      (receiver === 'all' || p.receivedBy === receiver));
  }, [ledger, dq, eventId, method, receiver]);
  const total = rows.reduce((a, p) => a + (p.reversesId || ledger.reversedIds.has(p.id) ? 0 : p.amount), 0);

  const reverse = async (p: PaymentRow) => {
    const m = ledger.memberById.get(p.memberId);
    const reason = await askText(`إلغاء الوصل ${arDigits(p.receiptNo)} بقيد عكسي؟`, {
      detail: <>دفعة <Money n={p.amount} /> من {m?.fullName}. تبقى الدفعة في السجل مشطوبة، ويُضاف قيد عكسي بسببك.</>,
      label: 'سبب الإلغاء (إلزامي)', placeholder: 'مثلاً: سُجّلت لغير صاحبها', required: true, ok: 'إلغاء الدفعة', danger: true,
    });
    if (reason) await run(() => backend.reversePayment(p.id, reason), 'أُلغيت الدفعة بقيد عكسي');
  };

  return (
    <>
      <div className="toolbar" role="search">
        <label className="search"><Icon name="search" size={18} /><span className="sr-only">بحث</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث باسم الدافع…" /></label>
        <select className="input" value={eventId} onChange={(e) => setEventId(e.target.value)} aria-label="المناسبة">
          <option value="all">كل المناسبات</option>
          <option value="general">الدفعات العامة</option>
          {ledger.events.filter((e) => e.status !== 'draft').map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
        </select>
        <select className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod | 'all')} aria-label="الطريقة">
          <option value="all">كل الطرق</option>
          {(Object.keys(PAYMENT_METHOD_TEXT) as PaymentMethod[]).map((k) => <option key={k} value={k}>{PAYMENT_METHOD_TEXT[k]}</option>)}
        </select>
        <select className="input" value={receiver} onChange={(e) => setReceiver(e.target.value)} aria-label="المستلم">
          <option value="all">كل المستلمين</option>
          {receivers.map((r) => <option key={r} value={r}>{name(r)}</option>)}
        </select>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>الوصل</th><th>التاريخ</th><th>الاسم</th><th>المناسبة</th><th className="n">المبلغ</th><th>الطريقة</th><th>المستلم</th><th>ملاحظة</th><th /></tr></thead>
          <tbody>
            {rows.slice(0, limit).map((p) => {
              const reversed = ledger.reversedIds.has(p.id);
              const struck = reversed || !!p.reversesId;
              const orig = p.reversesId ? byId.get(p.reversesId) : null;
              return (
                <tr key={p.id} className={struck ? 'struck' : ''}>
                  <td className="mono-no"><bdi>{arDigits(p.receiptNo)}</bdi></td>
                  <td className="small">{fmtDateTime(p.createdAt)}</td>
                  <td className="name">{ledger.memberById.get(p.memberId)?.fullName}</td>
                  <td className="small">
                    {p.reversesId ? <Pill tone="bad">قيد عكسي للوصل <bdi>{arDigits(orig?.receiptNo ?? 0)}</bdi></Pill>
                      : reversed ? <><Pill tone="muted">ملغاة</Pill> </> : null}
                    {!p.reversesId ? (p.eventId ? ledger.eventById.get(p.eventId)?.title : 'دفعة عامة') : null}
                  </td>
                  <td className="n amt">{p.reversesId ? '−' : ''}<Money n={p.amount} /></td>
                  <td className="small">{PAYMENT_METHOD_TEXT[p.method]}</td>
                  <td className="small">{name(p.receivedBy)}</td>
                  <td className="small dim" style={{ maxWidth: 220 }}>{p.note ?? ''}</td>
                  <td className="actions">
                    <button className="btn sm ghost" onClick={() => onReceipt(p)}><Icon name="receipt" size={16} />الوصل</button>
                    {!struck ? <Btn className="sm ghost" busy={busy} onClick={() => reverse(p)} aria-label={`إلغاء الوصل ${p.receiptNo}`}><Icon name="undo" size={16} />إلغاء</Btn> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length ? <Empty icon="payments" title="لا دفعات">غيّر التصفية.</Empty> : null}
        <div className="table-foot">
          <span>المعروض <bdi>{arDigits(Math.min(limit, rows.length))}</bdi> من <bdi>{arDigits(rows.length)}</bdi> قيداً</span>
          <span>صافي المعروض (بلا الملغاة): <Money n={total} /></span>
        </div>
      </div>
      {rows.length > limit ? <div className="row" style={{ justifyContent: 'center' }}><Btn onClick={() => setLimit((x) => x + 100)}>عرض المزيد</Btn></div> : null}
    </>
  );
}

function ClaimsTab({ ledger, claims, name }: { ledger: Ledger; claims: PaymentClaim[]; name: Namer }) {
  const { busy, run } = useAction();
  const pending = claims.filter((c) => c.status === 'pending');
  const done = claims.filter((c) => c.status !== 'pending').slice(0, 30);
  const resolve = async (c: PaymentClaim, confirm: boolean) => {
    const m = ledger.memberById.get(c.memberId);
    const ok = await askConfirm(confirm ? `تأكيد استلام ${formatIQD(c.amount)} من ${m?.fullName}؟` : `رفض تبليغ ${m?.fullName}؟`, {
      detail: confirm ? 'تُسجَّل دفعة بوصل رقمي ويصله إشعار.' : 'يصله إشعار بأن المستلم لم يجد المبلغ، ليتواصل معه.',
      ok: confirm ? 'تأكيد وتسجيل' : 'رفض التبليغ', danger: !confirm,
    });
    if (ok) await run(() => backend.resolveClaim(c.id, confirm), confirm ? 'أُكّد التبليغ وسُجّلت الدفعة' : 'رُفض التبليغ');
  };
  const row = (c: PaymentClaim, actions: boolean) => (
    <tr key={c.id}>
      <td><Link to={`/members?member=${c.memberId}`} className="link-btn">{ledger.memberById.get(c.memberId)?.fullName}</Link></td>
      <td className="small">{c.eventId ? ledger.eventById.get(c.eventId)?.title : 'دفعة عامة'}</td>
      <td className="n"><b><Money n={c.amount} /></b></td>
      <td className="small">{c.toProfileId ? name(c.toProfileId) : 'أمين الصندوق'}</td>
      <td className="small dim">{c.note ?? '—'}</td>
      <td className="small">{fmtAgo(c.createdAt)}</td>
      <td className="actions">
        {actions ? <>
          <Btn className="sm primary" icon="check" busy={busy} onClick={() => resolve(c, true)}>تأكيد</Btn>{' '}
          <Btn className="sm danger" busy={busy} onClick={() => resolve(c, false)}>رفض</Btn>
        </> : c.status === 'confirmed' ? <Pill tone="ok">أُكّد — {name(c.resolvedBy)}</Pill> : <Pill tone="bad">رُفض — {name(c.resolvedBy)}</Pill>}
      </td>
    </tr>
  );
  const head = <thead><tr><th>الفرد</th><th>المناسبة</th><th className="n">المبلغ</th><th>سلّمه إلى</th><th>ملاحظته</th><th>متى</th><th /></tr></thead>;
  return (
    <>
      <p className="small dim">الفرد يضغط «دفعتُ» في التطبيق، ولا يُعتمد المبلغ حتى يؤكده المستلم هنا.</p>
      <div className="table-wrap">
        <table>{head}<tbody>{pending.map((c) => row(c, true))}</tbody></table>
        {!pending.length ? <Empty icon="check" title="لا تبليغات تنتظر التأكيد" /> : null}
      </div>
      {done.length ? (
        <>
          <h2>المعالجة سابقاً</h2>
          <div className="table-wrap"><table>{head}<tbody>{done.map((c) => row(c, false))}</tbody></table></div>
        </>
      ) : null}
    </>
  );
}
