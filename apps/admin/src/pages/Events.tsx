import { arDigits, type EventStatus } from '@albuomar/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/icons';
import { Empty, ErrorBox, Loading, Money, PageHead, Pill, Progress, Tabs } from '../components/ui';
import { deadlineText, fmtDate, pct } from '../lib/format';
import { eventStatusText, modeText, STATUS_TONE } from '../lib/events';
import { useLedger } from '../lib/ledger';

type Tab = 'all' | EventStatus;

export default function Events() {
  const ledger = useLedger();
  const [tab, setTab] = useState<Tab>('all');
  if (ledger.error) return <><PageHead title="المناسبات" /><ErrorBox error={ledger.error} onRetry={() => void ledger.reload()} /></>;
  if (!ledger.data) return <><PageHead title="المناسبات" /><Loading /></>;
  const l = ledger.data;
  const count = (s: EventStatus) => l.events.filter((e) => e.status === s).length;
  // الجارية أولاً، ثم المسودات، ثم المغلقة والملغاة
  const rank: Record<EventStatus, number> = { published: 0, draft: 1, closed: 2, cancelled: 3 };
  const list = l.events.filter((e) => tab === 'all' || e.status === tab).sort((a, b) => rank[a.status] - rank[b.status]);

  return (
    <>
      <PageHead title="المناسبات" sub="عزاء، دية، فصل، زواج، مساعدة… لكل مناسبة عنوان ونص حر ومبلغ يُوزَّع على الأفراد.">
        <Link className="btn primary" to="/events/new"><Icon name="plus" size={18} />مناسبة جديدة</Link>
      </PageHead>
      <Tabs label="حالة المناسبات" value={tab} onChange={setTab} options={[
        { key: 'all', label: 'الكل' },
        { key: 'published', label: 'جارية', count: count('published') },
        { key: 'draft', label: 'مسودات', count: count('draft') },
        { key: 'closed', label: 'مغلقة' },
        { key: 'cancelled', label: 'ملغاة' },
      ]} />
      {list.length ? (
        <div className="grid wide">
          {list.map((e) => {
            const s = l.summaries.get(e.id);
            return (
              <Link key={e.id} to={e.status === 'draft' ? `/events/${e.id}/publish` : `/events/${e.id}`} className="card event-card">
                <div className="row between" style={{ flexWrap: 'nowrap', alignItems: 'flex-start' }}>
                  <h3>{e.title}</h3>
                  <span className="row tight">
                    {e.confidential ? <Pill tone="gold">سرية</Pill> : null}
                    <Pill tone={STATUS_TONE[e.status]}>{eventStatusText(e.status)}</Pill>
                  </span>
                </div>
                <div className="small dim">{modeText(e)}</div>
                {s ? (
                  <>
                    <div className="progress-row"><Progress value={s.percent} /><b className="num small">{pct(s.percent)}</b></div>
                    <div className="event-meta">
                      <span>المحصّل <Money n={s.collected} /></span>
                      <span>من <Money n={s.totalDue} /></span>
                      <span>واصل <bdi>{arDigits(s.paid)}</bdi> من <bdi>{arDigits(s.members - s.exempt)}</bdi></span>
                    </div>
                  </>
                ) : e.status === 'draft' ? (
                  <div className="note warn small"><Icon name="edit" size={16} />مسودة لم تُنشر — اضغط لإكمال المعالج والنشر</div>
                ) : <div className="small dim">ألغيت قبل النشر</div>}
                <div className="event-meta">
                  <span>{e.status === 'published' ? deadlineText(e.deadline) : e.publishedAt ? `نُشرت ${fmtDate(e.publishedAt)}` : `أُنشئت ${fmtDate(e.createdAt)}`}</span>
                  {e.beneficiary ? <span>لـ{e.beneficiary}</span> : null}
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="card"><Empty icon="events" title="لا مناسبات هنا">أنشئ مناسبة جديدة من الزر في الأعلى.</Empty></div>
      )}
    </>
  );
}
