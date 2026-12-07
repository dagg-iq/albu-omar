import { arDigits, BRANCHES, STATUS_TEXT, type AppEvent, type BranchKey, type DueStatus } from '@albuomar/shared';
import { useMemo, useState } from 'react';
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom';
import { askConfirm } from '../components/dialog';
import { Icon } from '../components/icons';
import { weightText } from '../components/MemberDrawer';
import { profileNamer, RecordPaymentModal, useProfiles } from '../components/payment';
import { Btn, Empty, ErrorBox, Field, Loading, Modal, Money, PageHead, Pill, Progress, StatusChip, Tabs, useAction } from '../components/ui';
import { backend } from '../lib/backend';
import { deadlineText, fmtDate, fmtDateTime, fromDateInput, pct, toDateInput } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { eventStatusText, modeText, STATUS_TONE } from '../lib/events';
import { searchMembers, useLedger } from '../lib/ledger';

type Filter = 'all' | DueStatus;

export default function EventDetail() {
  const { id } = useParams();
  const ledger = useLedger();
  const profiles = useProfiles();
  const navigate = useNavigate();
  const [filter, setFilter] = useState<Filter>('all');
  const [branch, setBranch] = useState<BranchKey | 'all'>('all');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [pay, setPay] = useState<{ memberId: number | null } | null>(null);
  const [editing, setEditing] = useState(false);
  const { busy, run } = useAction();

  const e = id ? ledger.data?.eventById.get(id) : undefined;
  const rows = useMemo(() => {
    if (!ledger.data || !e) return [];
    const l = ledger.data;
    return l.dues.filter((d) => d.eventId === e.id).map((d) => {
      const m = l.memberById.get(d.memberId);
      const line = l.statements.get(d.memberId)?.lines.find((x) => x.eventId === e.id);
      const status: DueStatus = line?.status ?? (d.amount ? 'unpaid' : 'exempt');
      return { d, m, paid: line?.paid ?? 0, remaining: line?.remaining ?? d.amount, status };
    }).sort((a, b) => (a.m?.sortOrder ?? 0) - (b.m?.sortOrder ?? 0));
  }, [ledger.data, e]);

  if (ledger.error) return <><PageHead title="المناسبة" /><ErrorBox error={ledger.error} onRetry={() => void ledger.reload()} /></>;
  if (!ledger.data || !profiles.data) return <><PageHead title="المناسبة" /><Loading /></>;
  if (!e) return <><PageHead title="المناسبة" /><div className="card"><Empty icon="events" title="المناسبة غير موجودة"><Link to="/events">العودة للمناسبات</Link></Empty></div></>;
  if (e.status === 'draft') return <Navigate to={`/events/${e.id}/publish`} replace />;

  const l = ledger.data;
  const s = l.summaries.get(e.id);
  const name = profileNamer(profiles.data);
  const branchRows = rows.filter((r) => branch === 'all' || r.m?.branch === branch);
  const found = new Set(searchMembers(dq, branchRows.map((r) => r.m!).filter(Boolean)).results.map((m) => m.id));
  const shown = branchRows.filter((r) => (filter === 'all' || r.status === filter) && found.has(r.d.memberId));
  const count = (st: DueStatus) => branchRows.filter((r) => r.status === st).length;
  const shownTotals = shown.reduce((a, r) => ({ due: a.due + r.d.amount, paid: a.paid + r.paid, rem: a.rem + r.remaining }), { due: 0, paid: 0, rem: 0 });

  const setStatus = async (status: 'closed' | 'cancelled' | 'published') => {
    const texts = {
      closed: { t: `إغلاق «${e.title}»؟`, d: 'تتوقف التذكيرات، ويبقى تسجيل دفعات المتأخرين ممكناً. يمكن إعادة فتحها.', ok: 'إغلاق', danger: false },
      cancelled: { t: `إلغاء «${e.title}» نهائياً؟`, d: 'تسقط حصص هذه المناسبة عن الجميع، وما دُفع لها يصير رصيداً لأصحابه يسدد مستحقاتهم الأخرى. لا يمكن التراجع.', ok: 'نعم، ألغِ المناسبة', danger: true },
      published: { t: `إعادة فتح «${e.title}»؟`, d: 'تعود جارية وتعود التذكيرات لمن لم يدفع.', ok: 'إعادة الفتح', danger: false },
    }[status];
    if (await askConfirm(texts.t, { detail: texts.d, ok: texts.ok, danger: texts.danger })) {
      await run(() => backend.setEventStatus(e.id, status), status === 'closed' ? 'أُغلقت المناسبة' : status === 'cancelled' ? 'أُلغيت المناسبة' : 'أُعيد فتح المناسبة');
    }
  };

  return (
    <>
      <PageHead title={e.title} sub={<span className="row tight" style={{ flexWrap: 'wrap' }}>
        <Pill tone={STATUS_TONE[e.status]}>{eventStatusText(e.status)}</Pill>
        {e.confidential ? <Pill tone="gold">سرية</Pill> : null}
        <span>{modeText(e)}</span>
      </span>}>
        <Btn icon="back" className="ghost" onClick={() => navigate('/events')}>المناسبات</Btn>
        {e.status !== 'cancelled' ? <Btn className="primary" icon="payments" onClick={() => setPay({ memberId: null })}>تسجيل دفعة</Btn> : null}
        <Link className="btn" to={`/reports?event=${e.id}`}><Icon name="print" size={18} />القائمة للطباعة</Link>
        {e.status !== 'cancelled' ? <Btn icon="edit" onClick={() => setEditing(true)}>تعديل النص</Btn> : null}
        {e.status === 'published' ? <Btn busy={busy} onClick={() => setStatus('closed')}>إغلاق</Btn> : null}
        {e.status === 'closed' ? <Btn busy={busy} onClick={() => setStatus('published')}>إعادة فتح</Btn> : null}
        {e.status !== 'cancelled' ? <Btn className="danger" busy={busy} onClick={() => setStatus('cancelled')}>إلغاء المناسبة</Btn> : null}
      </PageHead>

      <div className="cols">
        <section className="card stack">
          {s ? (
            <>
              <div className="progress-row"><Progress value={s.percent} /><b className="num">{pct(s.percent)}</b></div>
              <div className="mini-stats">
                <div><span>المطلوب</span><b><Money n={s.totalDue} /></b></div>
                <div><span>المحصّل</span><b className="ok-text"><Money n={s.collected} /></b></div>
                <div><span>المتبقي</span><b className="bad-text"><Money n={s.remaining} /></b></div>
                <div><span>الفائض للصندوق</span><b><Money n={e.surplus} /></b></div>
              </div>
              <div className="row tight" style={{ flexWrap: 'wrap' }}>
                <span className="chip paid">واصل {arDigits(s.paid)}</span>
                <span className="chip partial">جزئي {arDigits(s.partial)}</span>
                <span className="chip unpaid">لم يدفع {arDigits(s.unpaid)}</span>
                <span className="chip exempt">معفى {arDigits(s.exempt)}</span>
              </div>
            </>
          ) : <p className="note warn"><Icon name="alert" size={18} />المناسبة ملغاة: لا تُحسب حصصها على أحد.</p>}
        </section>
        <section className="card">
          <dl className="kv">
            <dt>لمن</dt><dd>{e.beneficiary ?? '—'}</dd>
            <dt>آخر موعد</dt><dd>{e.status === 'published' ? deadlineText(e.deadline) : fmtDate(e.deadline)}</dd>
            <dt>نُشرت</dt><dd>{fmtDateTime(e.publishedAt)}</dd>
            <dt>أنشأها</dt><dd>{name(e.createdBy)}</dd>
          </dl>
        </section>
      </div>
      {e.body ? <section className="card"><p className="body-text">{e.body}</p></section> : null}

      <section className="stack">
        <div className="section-title">
          <h2>الأفراد في هذه المناسبة</h2>
          <div className="toolbar">
            <label className="search"><Icon name="search" size={18} /><span className="sr-only">بحث</span><input value={q} onChange={(x) => setQ(x.target.value)} placeholder="ابحث بالاسم…" /></label>
            <select className="input" value={branch} onChange={(x) => setBranch(x.target.value as BranchKey | 'all')} aria-label="الفرع">
              <option value="all">كل الفروع</option>
              {(Object.keys(BRANCHES) as BranchKey[]).map((b) => <option key={b} value={b}>{BRANCHES[b].title}</option>)}
            </select>
          </div>
        </div>
        <Tabs label="الحالة" value={filter} onChange={setFilter} options={[
          { key: 'all', label: 'الكل', count: branchRows.length },
          ...(['unpaid', 'partial', 'paid', 'exempt'] as DueStatus[]).map((k) => ({ key: k, label: STATUS_TEXT[k], count: count(k) })),
        ]} />
        <div className="table-wrap">
          <table>
            <thead><tr><th>رقم</th><th>الاسم</th><th>الفرع</th><th className="n">الحصة</th><th className="n">المدفوع</th><th className="n">المتبقي</th><th>الحالة</th><th /></tr></thead>
            <tbody>
              {shown.map((r) => (
                <tr key={r.d.memberId}>
                  <td className="no"><bdi>{arDigits(r.d.memberId)}</bdi></td>
                  <td><Link to={`/members?member=${r.d.memberId}`} className="link-btn">{r.m?.fullName}</Link>{r.d.exemptReason || r.d.weight !== 1 ? <span className="cell-sub">{r.d.exemptReason ?? weightText(r.d.weight)}</span> : null}</td>
                  <td className="small dim">{r.m ? BRANCHES[r.m.branch].short : ''}</td>
                  <td className="n"><Money n={r.d.amount} /></td>
                  <td className="n">{r.paid ? <Money n={r.paid} /> : <span className="faint">—</span>}</td>
                  <td className="n">{r.remaining ? <b className="bad-text"><Money n={r.remaining} /></b> : <span className="faint">—</span>}</td>
                  <td><StatusChip status={r.status} /></td>
                  <td className="actions">
                    {r.remaining > 0 && e.status !== 'cancelled' ? <button className="btn sm soft" onClick={() => setPay({ memberId: r.d.memberId })}>تسجيل دفعة</button> : null}
                  </td>
                </tr>
              ))}
            </tbody>
            {shown.length ? (
              <tfoot><tr><td colSpan={3}>المجموع (<bdi>{arDigits(shown.length)}</bdi>)</td><td className="n"><Money n={shownTotals.due} /></td><td className="n"><Money n={shownTotals.paid} /></td><td className="n"><Money n={shownTotals.rem} /></td><td colSpan={2} /></tr></tfoot>
            ) : null}
          </table>
          {!shown.length ? <Empty title="لا أحد هنا">غيّر التصفية أو البحث.</Empty> : null}
        </div>
      </section>

      {pay ? <RecordPaymentModal ledger={l} memberId={pay.memberId} eventId={pay.memberId ? e.id : null} onClose={() => setPay(null)} /> : null}
      {editing ? <EditEvent event={e} onClose={() => setEditing(false)} /> : null}
    </>
  );
}

/** بعد النشر: النص والموعد والجهة والسرية فقط (المبالغ ثابتة) */
function EditEvent({ event, onClose }: { event: AppEvent; onClose: () => void }) {
  const [title, setTitle] = useState(event.title);
  const [body, setBody] = useState(event.body);
  const [beneficiary, setBeneficiary] = useState(event.beneficiary ?? '');
  const [deadline, setDeadline] = useState(toDateInput(event.deadline));
  const [confidential, setConfidential] = useState(event.confidential);
  const { busy, run } = useAction();
  const save = async () => {
    const r = await run(() => backend.updateEvent(event.id, { title, body, beneficiary: beneficiary.trim() || null, deadline: fromDateInput(deadline), confidential }), 'حُفظ التعديل');
    if (r) onClose();
  };
  return (
    <Modal title="تعديل نص المناسبة" onClose={onClose}
      footer={<><Btn className="primary" icon="check" busy={busy} onClick={save}>حفظ</Btn><Btn onClick={onClose}>إلغاء</Btn></>}>
      <p className="note info"><Icon name="alert" size={18} />المبالغ لا تتغير بعد النشر. لتغييرها: ألغِ المناسبة وأنشئ غيرها.</p>
      <Field label="العنوان"><input className="input" value={title} onChange={(x) => setTitle(x.target.value)} autoFocus /></Field>
      <Field label="النص"><textarea className="input" rows={5} value={body} onChange={(x) => setBody(x.target.value)} /></Field>
      <div className="form two">
        <Field label="لمن يُجمع"><input className="input" value={beneficiary} onChange={(x) => setBeneficiary(x.target.value)} /></Field>
        <Field label="آخر موعد"><input className="input" type="date" value={deadline} onChange={(x) => setDeadline(x.target.value)} /></Field>
      </div>
      <label className="check"><input type="checkbox" checked={confidential} onChange={(x) => setConfidential(x.target.checked)} />مناسبة سرية</label>
    </Modal>
  );
}

