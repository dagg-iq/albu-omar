import { arDigits, BRANCHES, formatIQD, type BranchKey } from '@albuomar/shared';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { PaperHead, printDoc } from '../components/print';
import { Btn, Empty, ErrorBox, Field, Loading, Money, PageHead, Segmented, useAction } from '../components/ui';
import { fmtDate } from '../lib/format';
import { modeText } from '../lib/events';
import { exportSheet } from '../lib/excel';
import { useLedger, type Ledger } from '../lib/ledger';

type Kind = 'event' | 'outstanding';
export interface ReportRow { memberId: number; name: string; amount: number; notes: string; branch: BranchKey }
export interface ReportGroup { title: string | null; rows: ReportRow[] }
export interface Report { title: string; sub: string; amountLabel: string; groups: ReportGroup[]; total: number; count: number; extra: string[] }

function buildReport(l: Ledger, kind: Kind, eventId: string, branch: BranchKey | 'all', unpaidOnly: boolean, groupByBranch: boolean): Report | null {
  const members = l.members.filter((m) => branch === 'all' || m.branch === branch);
  let rows: ReportRow[] = [];
  let title = '';
  let sub = '';
  let amountLabel = 'المبلغ';
  const extra: string[] = [];
  if (kind === 'event') {
    const e = l.eventById.get(eventId);
    if (!e) return null;
    title = e.title;
    sub = `${modeText(e)}${e.deadline ? ` · آخر موعد ${fmtDate(e.deadline)}` : ''}`;
    for (const m of members) {
      const d = l.dueByKey.get(`${e.id}|${m.id}`);
      if (!d) continue;
      const line = l.statements.get(m.id)?.lines.find((x) => x.eventId === e.id);
      const paid = line?.paid ?? 0;
      const rem = line?.remaining ?? d.amount;
      const status = line?.status ?? (d.amount ? 'unpaid' : 'exempt');
      if (unpaidOnly && !(status === 'unpaid' || status === 'partial')) continue;
      const notes = status === 'paid' ? 'واصل'
        : status === 'exempt' ? `معفى${d.exemptReason ? ` — ${d.exemptReason}` : ''}`
        : status === 'partial' ? (unpaidOnly ? `من أصل ${formatIQD(d.amount)} (دفع ${formatIQD(paid)})` : `دفع ${formatIQD(paid)} — الباقي ${formatIQD(rem)}`)
        : '';
      rows.push({ memberId: m.id, name: m.fullName, amount: unpaidOnly ? rem : d.amount, notes, branch: m.branch });
    }
    if (unpaidOnly) amountLabel = 'المتبقي';
    const s = l.summaries.get(e.id);
    if (s) extra.push(`المطلوب ${formatIQD(s.totalDue)}`, `المحصّل ${formatIQD(s.collected)}`, `المتبقي ${formatIQD(s.remaining)}`, `واصل ${arDigits(s.paid)} · جزئي ${arDigits(s.partial)} · لم يدفع ${arDigits(s.unpaid)} · معفى ${arDigits(s.exempt)}`);
  } else {
    title = 'كشف المتبقي على الأفراد';
    sub = 'كل المناسبات الجارية والمغلقة';
    amountLabel = 'المتبقي';
    for (const m of members) {
      const st = l.statements.get(m.id);
      if (!st || st.outstanding <= 0) continue;
      const notes = st.lines.filter((x) => x.remaining > 0).map((x) => `${l.eventById.get(x.eventId)?.title ?? ''}: ${formatIQD(x.remaining)}`).join('، ');
      rows.push({ memberId: m.id, name: m.fullName, amount: st.outstanding, notes, branch: m.branch });
    }
  }
  if (branch !== 'all') sub += ` · ${BRANCHES[branch].title}`;
  if (unpaidOnly && kind === 'event') sub += ' · غير الواصلين فقط';
  rows = rows.sort((a, b) => (l.memberById.get(a.memberId)?.sortOrder ?? 0) - (l.memberById.get(b.memberId)?.sortOrder ?? 0));
  const groups: ReportGroup[] = groupByBranch && branch === 'all'
    ? (Object.keys(BRANCHES) as BranchKey[]).map((b) => ({ title: BRANCHES[b].title, rows: rows.filter((r) => r.branch === b) })).filter((g) => g.rows.length)
    : [{ title: null, rows }];
  return { title, sub, amountLabel, groups, total: rows.reduce((a, r) => a + r.amount, 0), count: rows.length, extra };
}

export default function Reports() {
  const ledger = useLedger();
  const [params] = useSearchParams();
  const [kind, setKind] = useState<Kind>('event');
  const [eventId, setEventId] = useState(params.get('event') ?? '');
  const [branch, setBranch] = useState<BranchKey | 'all'>('all');
  const [unpaidOnly, setUnpaidOnly] = useState(false);
  const [group, setGroup] = useState(true);
  const { busy, run } = useAction();

  const events = useMemo(() => (ledger.data?.events ?? []).filter((e) => e.status === 'published' || e.status === 'closed'), [ledger.data]);
  const ev = eventId && events.some((e) => e.id === eventId) ? eventId : events[0]?.id ?? '';
  const report = useMemo(() => (ledger.data ? buildReport(ledger.data, kind, ev, branch, unpaidOnly, group) : null), [ledger.data, kind, ev, branch, unpaidOnly, group]);

  if (ledger.error) return <><PageHead title="التقارير" /><ErrorBox error={ledger.error} onRetry={() => void ledger.reload()} /></>;
  if (!ledger.data) return <><PageHead title="التقارير" /><Loading /></>;

  const print = () => report && printDoc(<ReportPaper r={report} />, report.title);
  const excel = () => report && run(() => exportSheet(report), 'نُزّل ملف Excel');

  return (
    <>
      <PageHead title="التقارير" sub="قائمة بنفس شكل قائمة الشيخ (ت، الاسم، المبلغ، الملاحظات) — للطباعة على A4 أو حفظها PDF أو Excel.">
        <Btn icon="excel" busy={busy} onClick={excel} disabled={!report?.count}>تصدير Excel</Btn>
        <Btn className="primary" icon="print" onClick={print} disabled={!report?.count}>طباعة / PDF</Btn>
      </PageHead>
      <section className="card stack">
        <Segmented label="نوع التقرير" value={kind} onChange={setKind} options={[
          { key: 'event', label: 'قائمة مناسبة', hint: 'حصة كل فرد وحالته في مناسبة واحدة' },
          { key: 'outstanding', label: 'كشف المتبقي', hint: 'ما بقي على كل فرد من كل المناسبات' },
        ]} />
        <div className="form">
          {kind === 'event' ? (
            <Field label="المناسبة">
              <select className="input" value={ev} onChange={(e) => setEventId(e.target.value)}>
                {events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
              </select>
            </Field>
          ) : null}
          <Field label="الفرع">
            <select className="input" value={branch} onChange={(e) => setBranch(e.target.value as BranchKey | 'all')}>
              <option value="all">كل الفروع</option>
              {(Object.keys(BRANCHES) as BranchKey[]).map((b) => <option key={b} value={b}>{BRANCHES[b].title}</option>)}
            </select>
          </Field>
          <div className="stack" style={{ gap: 8, paddingTop: 26 }}>
            {kind === 'event' ? <label className="check"><input type="checkbox" checked={unpaidOnly} onChange={(e) => setUnpaidOnly(e.target.checked)} />غير الواصلين فقط</label> : null}
            {branch === 'all' ? <label className="check"><input type="checkbox" checked={group} onChange={(e) => setGroup(e.target.checked)} />تقسيم حسب الفرع</label> : null}
          </div>
        </div>
      </section>
      {report && report.count ? (
        <div className="paper-preview" aria-label="معاينة الطباعة"><ReportPaper r={report} /></div>
      ) : (
        <div className="card"><Empty icon="reports" title="لا أحد في هذه القائمة">{kind === 'event' && !events.length ? 'لا مناسبات منشورة بعد.' : 'غيّر الاختيارات.'}</Empty></div>
      )}
    </>
  );
}

export function ReportPaper({ r }: { r: Report }) {
  const starts: number[] = [];
  r.groups.reduce((n, g) => { starts.push(n); return n + g.rows.length; }, 0);
  return (
    <div className="paper">
      <PaperHead title={r.title} sub={r.sub} />
      <table className="paper-table">
        <thead><tr><th>ت</th><th>الاسم</th><th>{r.amountLabel}</th><th>الملاحظات</th></tr></thead>
        <tbody>
          {r.groups.map((g, i) => <GroupRows key={g.title ?? 'all'} g={g} start={starts[i] ?? 0} />)}
        </tbody>
        <tfoot>
          <tr><td className="t" /><td>المجموع — <bdi>{arDigits(r.count)}</bdi> فرداً</td><td className="amt"><Money n={r.total} /></td><td /></tr>
        </tfoot>
      </table>
      {r.extra.length ? <div className="paper-sum">{r.extra.map((x) => <span key={x}>{x}</span>)}</div> : null}
      <div className="paper-sign"><span>المسؤول: ............................</span><span>التوقيع: ............................</span></div>
    </div>
  );
}

function GroupRows({ g, start }: { g: ReportGroup; start: number }) {
  return (
    <>
      {g.title ? <tr className="group"><td colSpan={4}>{g.title} (<bdi>{arDigits(g.rows.length)}</bdi>)</td></tr> : null}
      {g.rows.map((row, i) => (
        <tr key={row.memberId}>
          <td className="t">{arDigits(start + i + 1)}</td>
          <td>{row.name}</td>
          <td className="amt"><Money n={row.amount} /></td>
          <td className="notes">{row.notes}</td>
        </tr>
      ))}
    </>
  );
}

