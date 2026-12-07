import { useState } from 'react';
import { Icon } from '../components/icons';
import { profileNamer, useProfiles } from '../components/payment';
import { Empty, ErrorBox, Loading, PageHead } from '../components/ui';
import { backend } from '../lib/backend';
import { fmtDateTime } from '../lib/format';
import { useDebounced, useQuery } from '../lib/hooks';
import { arDigits, normalizeArabic } from '@albuomar/shared';

const AREA: Record<string, string> = {
  event: 'المناسبات', payment: 'الدفعات', member: 'الأفراد', profile: 'الحسابات', account: 'التسجيل', verification: 'طلبات التسجيل',
  post: 'الإعلانات', expense: 'الصندوق', settings: 'الإعدادات',
};

export default function Audit() {
  const q = useQuery(() => backend.listAudit(), [], ['events', 'payments', 'members', 'profiles', 'verifications', 'posts', 'expenses', 'settings', 'claims']);
  const profiles = useProfiles();
  const [area, setArea] = useState('all');
  const [actor, setActor] = useState('all');
  const [text, setText] = useState('');
  const dt = useDebounced(text);
  const [limit, setLimit] = useState(100);

  if (q.error) return <><PageHead title="سجل العمليات" /><ErrorBox error={q.error} onRetry={() => void q.reload()} /></>;
  if (!q.data || !profiles.data) return <><PageHead title="سجل العمليات" /><Loading /></>;
  const name = profileNamer(profiles.data);
  const actors = [...new Set(q.data.map((a) => a.actorId))];
  const needle = normalizeArabic(dt);
  const rows = q.data.filter((a) => (area === 'all' || a.action.split('.')[0] === area) && (actor === 'all' || a.actorId === actor) && (!needle || normalizeArabic(a.summary).includes(needle)));

  return (
    <>
      <PageHead title="سجل العمليات" sub="كل ما فعله كل مسؤول — لا يُعدّل ولا يُحذف." />
      <div className="toolbar" role="search">
        <label className="search"><Icon name="search" size={18} /><span className="sr-only">بحث</span><input value={text} onChange={(e) => setText(e.target.value)} placeholder="ابحث في الوصف…" /></label>
        <select className="input" value={area} onChange={(e) => setArea(e.target.value)} aria-label="القسم">
          <option value="all">كل الأقسام</option>
          {Object.entries(AREA).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
        <select className="input" value={actor} onChange={(e) => setActor(e.target.value)} aria-label="الفاعل">
          <option value="all">كل المسؤولين</option>
          {actors.map((a) => <option key={a} value={a}>{name(a)}</option>)}
        </select>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>الوقت</th><th>من</th><th>القسم</th><th>العملية</th></tr></thead>
          <tbody>
            {rows.slice(0, limit).map((a) => (
              <tr key={a.id}>
                <td className="small" style={{ whiteSpace: 'nowrap' }}>{fmtDateTime(a.at)}</td>
                <td><b>{name(a.actorId)}</b></td>
                <td className="small dim">{AREA[a.action.split('.')[0] ?? ''] ?? a.action}</td>
                <td>{arDigits(a.summary)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!rows.length ? <Empty icon="audit" title="لا عمليات" /> : null}
      </div>
      {rows.length > limit ? <div className="row" style={{ justifyContent: 'center' }}><button className="btn" onClick={() => setLimit((x) => x + 100)}>عرض المزيد</button></div> : null}
    </>
  );
}
