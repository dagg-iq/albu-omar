import { arDigits, countOf, type AuditEntry } from '@albuomar/shared';
import { Link } from 'react-router-dom';
import { Icon } from '../components/icons';
import { StorageCard } from '../components/storage';
import { profileNamer, useProfiles, type Namer } from '../components/payment';
import { Empty, ErrorBox, Loading, Money, PageHead, Pill, Progress, Stat } from '../components/ui';
import { useAuth } from '../lib/auth';
import { backend } from '../lib/backend';
import { deadlineText, daysUntil, fmtAgo, pct } from '../lib/format';
import { useQuery } from '../lib/hooks';
import { useLedger } from '../lib/ledger';

export default function Overview() {
  const { session, isAdmin } = useAuth();
  const ledger = useLedger();
  const profiles = useProfiles();
  const extra = useQuery(async () => {
    const [verifications, claims, fund, audit] = await Promise.all([
      backend.listVerifications(), backend.listClaims('pending'), backend.fund(), backend.listAudit(),
    ]);
    return { pendingRequests: verifications.filter((v) => v.outcome === 'pending').length, claims: claims.length, fund, audit: audit.slice(0, 8) };
  }, [], ['verifications', 'claims', 'payments', 'expenses', 'events', 'members', 'posts', 'settings', 'profiles']);

  const err = ledger.error ?? extra.error ?? profiles.error;
  if (err) return <><PageHead title="نظرة عامة" /><ErrorBox error={err} onRetry={() => { void ledger.reload(); void extra.reload(); void profiles.reload(); }} /></>;
  if (!ledger.data || !extra.data || !profiles.data) return <><PageHead title="نظرة عامة" /><Loading /></>;

  const l = ledger.data;
  const x = extra.data;
  const name = profileNamer(profiles.data);
  const active = l.members.filter((m) => m.status === 'active');
  const activeIds = new Set(active.map((m) => m.id));
  const registered = new Set(profiles.data.filter((p) => p.status === 'approved' && p.memberId !== null && activeIds.has(p.memberId)).map((p) => p.memberId)).size;
  const regPct = active.length ? Math.floor((registered * 100) / active.length) : 0;
  const running = l.events.filter((e) => e.status === 'published');
  const outstanding = [...l.statements.values()].reduce((a, s) => a + s.outstanding, 0);
  const owing = [...l.statements.values()].filter((s) => s.outstanding > 0).length;
  const drafts = l.events.filter((e) => e.status === 'draft');
  const overdue = running.filter((e) => e.deadline && daysUntil(e.deadline) < 0);

  const todo = [
    x.pendingRequests > 0 && { text: `${countOf(x.pendingRequests, 'طلب تسجيل', 'طلبا تسجيل', 'طلبات تسجيل')} بانتظار المراجعة`, to: '/requests', btn: 'مراجعة الطلبات' },
    x.claims > 0 && { text: `${countOf(x.claims, 'تبليغ «دفعتُ»', 'تبليغا «دفعتُ»', 'تبليغات «دفعتُ»')} بانتظار التأكيد`, to: '/payments?tab=claims', btn: 'تأكيد الدفعات' },
    ...drafts.map((e) => ({ text: `المسودة «${e.title}» لم تُنشر بعد`, to: `/events/${e.id}/publish`, btn: 'إكمال ونشر' })),
    ...overdue.map((e) => ({ text: `فات موعد «${e.title}» وما زال فيها متبقٍ`, to: `/events/${e.id}`, btn: 'فتح المناسبة' })),
  ].filter(Boolean) as { text: string; to: string; btn: string }[];

  const hour = new Date().getHours();
  return (
    <>
      <PageHead title="نظرة عامة" sub={`${hour < 12 ? 'صباح الخير' : 'مساء الخير'}، ${session?.profile.displayName ?? ''}.`}>
        <Link className="btn" to="/payments"><Icon name="payments" size={18} />تسجيل دفعة</Link>
        <Link className="btn primary" to="/events/new"><Icon name="plus" size={18} />مناسبة جديدة</Link>
      </PageHead>

      <div className="grid">
        <Link to="/members?registered=yes" className="stat-link">
          <Stat label="المسجّلون في التطبيق" icon="members"
            value={<><bdi className="num">{arDigits(registered)}</bdi> <span className="small dim">من <bdi>{arDigits(active.length)}</bdi></span></>}
            hint={<span className="progress-row"><Progress value={regPct} label="نسبة المسجلين" /><b className="small">{pct(regPct)}</b></span>} />
        </Link>
        <Link to="/requests" className="stat-link">
          <Stat label="طلبات التسجيل" icon="requests" tone={x.pendingRequests ? 'warn' : undefined}
            value={<bdi className="num">{arDigits(x.pendingRequests)}</bdi>} hint={x.pendingRequests ? 'بانتظار مراجعتك' : 'لا طلبات معلّقة'} />
        </Link>
        <Link to="/payments?tab=claims" className="stat-link">
          <Stat label="تبليغات «دفعتُ»" icon="receipt" tone={x.claims ? 'warn' : undefined}
            value={<bdi className="num">{arDigits(x.claims)}</bdi>} hint={x.claims ? 'تنتظر تأكيد المستلم' : 'لا تبليغات معلّقة'} />
        </Link>
        <Link to="/fund" className="stat-link">
          <Stat label="رصيد الصندوق" icon="fund" tone="hero" value={<Money n={x.fund.balance} />}
            hint={<>وارد <Money n={x.fund.income} /> · صادر <Money n={x.fund.expenses} /></>} />
        </Link>
      </div>

      <div className="cols">
        <section className="card" aria-labelledby="running-h">
          <div className="card-head">
            <h2 id="running-h">المناسبات الجارية</h2>
            <span className="small dim">المتبقي على الجميع <Money n={outstanding} /> · على <bdi>{arDigits(owing)}</bdi> فرداً</span>
          </div>
          {running.length ? (
            <div className="list">
              {running.map((e) => {
                const s = l.summaries.get(e.id);
                if (!s) return null;
                const payers = s.members - s.exempt;
                return (
                  <div key={e.id} className="list-item" style={{ alignItems: 'stretch', flexDirection: 'column', gap: 8 }}>
                    <div className="row between">
                      <Link to={`/events/${e.id}`} className="link-btn" style={{ fontSize: 16 }}>{e.title}</Link>
                      <span className="row tight small dim">
                        {e.confidential ? <Pill tone="gold">سرية</Pill> : null}
                        <span>{deadlineText(e.deadline)}</span>
                      </span>
                    </div>
                    <div className="progress-row">
                      <Progress value={s.percent} label={`نسبة جمع ${e.title}`} />
                      <b className="num">{pct(s.percent)}</b>
                    </div>
                    <div className="event-meta">
                      <span>المحصّل <Money n={s.collected} /> من <Money n={s.totalDue} /></span>
                      <span>المتبقي <b className="bad-text"><Money n={s.remaining} /></b></span>
                      <span>واصل <bdi className="num">{arDigits(s.paid)}</bdi> من <bdi className="num">{arDigits(payers)}</bdi>{s.partial ? <> · جزئي <bdi className="num">{arDigits(s.partial)}</bdi></> : null}</span>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <Empty icon="events" title="لا مناسبات جارية">أنشئ مناسبة جديدة لتبدأ الجمع.</Empty>
          )}
        </section>

        <div className="stack lg">
          <section className="card" aria-labelledby="todo-h">
            <div className="card-head"><h2 id="todo-h">يحتاج انتباهك</h2></div>
            {todo.length ? (
              <div className="list">
                {todo.map((t) => (
                  <div key={t.to + t.text} className="list-item">
                    <span className="grow">{t.text}</span>
                    <Link className="btn sm soft" to={t.to}>{t.btn}</Link>
                  </div>
                ))}
              </div>
            ) : <p className="dim small">لا شيء ينتظرك الآن. الحمد لله.</p>}
          </section>
          <section className="card" aria-labelledby="audit-h">
            <div className="card-head">
              <h2 id="audit-h">آخر العمليات</h2>
              <Link to="/audit" className="small">السجل كاملاً</Link>
            </div>
            <AuditList entries={x.audit} name={name} />
          </section>
          {isAdmin ? <StorageCard /> : null}
        </div>
      </div>
    </>
  );
}

export function AuditList({ entries, name }: { entries: AuditEntry[]; name: Namer }) {
  if (!entries.length) return <Empty icon="audit" title="لا عمليات بعد" />;
  return (
    <div>
      {entries.map((a) => (
        <div key={a.id} className="audit-line">
          <span className="audit-dot" />
          <div style={{ minWidth: 0 }}>
            <div>{arDigits(a.summary)}</div>
            <div className="small dim">{name(a.actorId)} · {fmtAgo(a.at)}</div>
          </div>
        </div>
      ))}
    </div>
  );
}
