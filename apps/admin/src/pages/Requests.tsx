import { arDigits, BRANCHES, normalizeArabic, VERIFY_REASON_TEXT, type IdVerification, type Member, type Profile } from '@albuomar/shared';
import { useEffect, useMemo, useState } from 'react';
import { askConfirm, askText } from '../components/dialog';
import { Icon } from '../components/icons';
import { MemberPicker } from '../components/MemberPicker';
import { profileNamer, useProfiles } from '../components/payment';
import { Btn, Empty, ErrorBox, Loading, PageHead, Pill, Tabs, useAction } from '../components/ui';
import { backend } from '../lib/backend';
import { fmtAgo, fmtDateTime } from '../lib/format';
import { useQuery } from '../lib/hooks';

type Tab = 'pending' | 'approved' | 'rejected';
const DECISION_TEXT: Record<IdVerification['decision'], string> = { approve: 'مطابق', review: 'يحتاج مراجعة', reject: 'غير مطابق' };

export default function Requests() {
  const q = useQuery(async () => {
    const [verifications, members] = await Promise.all([backend.listVerifications(), backend.listMembers()]);
    return { verifications, members };
  }, [], ['verifications', 'members']);
  const profiles = useProfiles();
  const [tab, setTab] = useState<Tab>('pending');
  const [sel, setSel] = useState<string | null>(null);

  const list = useMemo(() => (q.data?.verifications ?? []).filter((v) => v.outcome === tab), [q.data, tab]);
  useEffect(() => {
    if (!list.some((v) => v.id === sel)) setSel(list[0]?.id ?? null);
  }, [list, sel]);

  const err = q.error ?? profiles.error;
  if (err) return <><PageHead title="طلبات التسجيل" /><ErrorBox error={err} onRetry={() => void q.reload()} /></>;
  if (!q.data || !profiles.data) return <><PageHead title="طلبات التسجيل" /><Loading /></>;
  const count = (t: Tab) => q.data!.verifications.filter((v) => v.outcome === t).length;
  const current = list.find((v) => v.id === sel) ?? null;
  const pmap = new Map(profiles.data.map((p) => [p.id, p]));

  return (
    <>
      <PageHead title="طلبات التسجيل" sub="من سجّل بالبطاقة الوطنية ولم يُقبل تلقائياً: قارن الاسم المكتوب بالهوية والقائمة، ثم اقبل أو ارفض." />
      <Tabs label="حالة الطلبات" value={tab} onChange={setTab} options={[
        { key: 'pending', label: 'بانتظار المراجعة', count: count('pending') },
        { key: 'approved', label: 'مقبولة' },
        { key: 'rejected', label: 'مرفوضة' },
      ]} />
      {!list.length ? (
        <div className="card"><Empty icon="requests" title={tab === 'pending' ? 'لا طلبات تنتظر المراجعة' : 'لا شيء هنا'}>{tab === 'pending' ? 'كل طلب جديد يظهر هنا مع إشعار.' : null}</Empty></div>
      ) : (
        <div className="cols list-detail">
          <div className="card flush" role="listbox" aria-label="الطلبات">
            {list.map((v) => (
              <button key={v.id} role="option" aria-selected={v.id === sel} className={`req-item${v.id === sel ? ' on' : ''}`} onClick={() => setSel(v.id)}>
                <b>{v.typedName}</b>
                <span className="row tight small">
                  <Pill tone={v.decision === 'reject' ? 'bad' : v.decision === 'review' ? 'warn' : 'ok'}>{DECISION_TEXT[v.decision]}</Pill>
                  <span className="dim">{fmtAgo(v.createdAt)}</span>
                </span>
              </button>
            ))}
          </div>
          {current ? <RequestDetail key={current.id} v={current} members={q.data.members} profile={pmap.get(current.profileId)} profiles={profiles.data} /> : null}
        </div>
      )}
    </>
  );
}

function RequestDetail({ v, members, profile, profiles }: { v: IdVerification; members: Member[]; profile?: Profile; profiles: Profile[] }) {
  const byId = new Map(members.map((m) => [m.id, m]));
  const claimedBy = new Map(profiles.filter((p) => p.memberId !== null && p.status === 'approved').map((p) => [p.memberId!, p]));
  const [choice, setChoice] = useState<number | null>(v.memberId ?? v.candidateIds[0] ?? null);
  const [other, setOther] = useState(false);
  const { busy, run } = useAction();
  const name = profileNamer(profiles);
  const typed = v.typedName.trim().split(/\s+/);
  const card = v.card ? [v.card.first, v.card.father, v.card.grandfather] : null;
  const chosen = choice !== null ? byId.get(choice) : null;
  const chosenTaken = chosen ? claimedBy.get(chosen.id) : undefined;

  const approve = async () => {
    if (!chosen) return;
    const ok = await askConfirm(`قبول ${v.typedName}؟`, {
      detail: <>يُربط الحساب بـ<b>{chosen.fullName}</b> (رقم <bdi>{arDigits(chosen.id)}</bdi>) ويصله إشعار القبول.</>, ok: 'قبول وربط',
    });
    if (ok) await run(() => backend.decideVerification(v.id, true, { memberId: chosen.id }), 'قُبل الطلب وفُعّل الحساب');
  };
  const reject = async () => {
    const note = await askText(`رفض طلب ${v.typedName}؟`, {
      detail: 'تصل الملاحظة لصاحب الطلب في التطبيق.', label: 'سبب الرفض (اختياري)', placeholder: 'مثلاً: الاسم ليس ضمن البالغين — راجع الشيخ', multiline: true, ok: 'رفض الطلب', danger: true,
    });
    if (note !== null) await run(() => backend.decideVerification(v.id, false, { note }), 'رُفض الطلب');
  };

  return (
    <section className="card stack lg" aria-label={`طلب ${v.typedName}`}>
      <div className="row between">
        <div>
          <h2>{v.typedName}</h2>
          <div className="small dim">قدّم الطلب {fmtDateTime(v.createdAt)}{profile ? <> · <bdi dir="ltr">{profile.phone}</bdi></> : null}</div>
        </div>
        <Pill tone={v.decision === 'reject' ? 'bad' : v.decision === 'review' ? 'warn' : 'ok'}>القرار الآلي: {DECISION_TEXT[v.decision]}</Pill>
      </div>

      <div className="id-images">
        {v.cardImageUrl ? <img src={v.cardImageUrl} alt="صورة الهوية" /> : <div className="id-ph"><Icon name="id" size={32} />صورة الهوية غير متاحة<span className="xs">(بيانات تجريبية — تظهر هنا صورة البطاقة المقوّمة)</span></div>}
        {v.faceUrl ? <img src={v.faceUrl} alt="صورة الوجه" style={{ borderRadius: '50%', aspectRatio: '1' }} /> : <div className="id-ph face"><Icon name="user" size={32} />صورة الوجه</div>}
      </div>

      <div className="table-wrap">
        <table className="compare">
          <thead><tr><th /><th>المكتوب</th><th>الهوية (قراءة آلية)</th></tr></thead>
          <tbody>
            {['الاسم', 'الأب', 'الجد'].map((label, i) => {
              const a = typed[i] ?? '';
              const b = card?.[i] ?? '';
              const diff = !!card && normalizeArabic(a) !== normalizeArabic(b);
              return (
                <tr key={label}>
                  <th scope="row">{label}</th>
                  <td className={diff ? 'diff' : ''}>{a || '—'}</td>
                  <td className={diff ? 'diff' : ''}>{card ? b || '—' : 'لم تُقرأ'}</td>
                </tr>
              );
            })}
            {v.card?.surname ? <tr><th scope="row">اللقب</th><td>—</td><td>{v.card.surname}</td></tr> : null}
          </tbody>
        </table>
      </div>

      {v.reasons.length ? (
        <div className="stack" style={{ gap: 6 }}>
          <h3>أسباب المراجعة</h3>
          {v.reasons.map((r) => <div key={r} className="note warn"><Icon name="alert" size={18} />{VERIFY_REASON_TEXT[r]}</div>)}
        </div>
      ) : null}

      {v.outcome === 'pending' ? (
        <>
          <div className="stack" style={{ gap: 8 }}>
            <h3>اربطه بـ</h3>
            {v.candidateIds.length ? v.candidateIds.map((id) => {
              const m = byId.get(id);
              if (!m) return null;
              const taken = claimedBy.get(id);
              return (
                <label key={id} className="cand">
                  <input type="radio" name={`cand-${v.id}`} checked={choice === id && !other} onChange={() => { setChoice(id); setOther(false); }} />
                  <span className="mono-no"><bdi>{arDigits(id)}</bdi></span>
                  <span style={{ flex: 1 }}><b>{m.fullName}</b><span className="cell-sub">{BRANCHES[m.branch].title}</span></span>
                  {taken ? <Pill tone="bad">مرتبط بحساب: {taken.phone}</Pill> : <Pill tone="ok">غير مستعمل</Pill>}
                </label>
              );
            }) : <p className="dim small">لا مرشحين من القائمة.</p>}
            <label className="cand">
              <input type="radio" name={`cand-${v.id}`} checked={other} onChange={() => { setOther(true); setChoice(null); }} />
              <span>فرد آخر من القائمة…</span>
            </label>
            {other ? <MemberPicker members={members.filter((m) => m.status === 'active')} value={choice} onChange={setChoice} label="الفرد" autoFocus /> : null}
            {chosenTaken ? <p className="note bad"><Icon name="alert" size={18} />{chosen?.fullName} مرتبط بحساب آخر ({chosenTaken.phone}). أوقف ذلك الحساب أولاً إن كان هاتفاً قديماً.</p> : null}
          </div>
          <div className="row">
            <Btn className="primary" icon="check" busy={busy} disabled={!chosen} onClick={approve}>قبول{chosen ? ` وربطه بـ${chosen.fullName.split(' ')[0]}` : ''}</Btn>
            <Btn className="danger" icon="close" busy={busy} onClick={reject}>رفض</Btn>
          </div>
        </>
      ) : (
        <dl className="kv">
          <dt>النتيجة</dt><dd>{v.outcome === 'approved' ? <Pill tone="ok">مقبول</Pill> : <Pill tone="bad">مرفوض</Pill>}</dd>
          {v.memberId && v.outcome === 'approved' ? <><dt>مرتبط بـ</dt><dd>{byId.get(v.memberId)?.fullName} (<bdi>{arDigits(v.memberId)}</bdi>)</dd></> : null}
          <dt>راجعه</dt><dd>{name(v.reviewedBy)} · {fmtDateTime(v.reviewedAt)}</dd>
          {v.rejectNote ? <><dt>الملاحظة</dt><dd>{v.rejectNote}</dd></> : null}
        </dl>
      )}
    </section>
  );
}
