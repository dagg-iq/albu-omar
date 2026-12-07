import { POST_KIND_TEXT, type Post, type PostKind } from '@albuomar/shared';
import { useState } from 'react';
import { askConfirm } from '../components/dialog';
import { Icon } from '../components/icons';
import { profileNamer, useProfiles } from '../components/payment';
import { Btn, Empty, ErrorBox, Field, Loading, Modal, PageHead, Pill, Segmented, Tabs, useAction } from '../components/ui';
import { backend } from '../lib/backend';
import { fmtAgo, fmtDateTime, fromDateTimeInput } from '../lib/format';
import { useQuery } from '../lib/hooks';

const KIND_TONE: Record<PostKind, 'accent' | 'muted' | 'gold'> = { announcement: 'accent', obituary: 'muted', happy: 'gold' };

export default function Posts() {
  const q = useQuery(async () => {
    const [posts, events] = await Promise.all([backend.listPosts(), backend.listEvents()]);
    return { posts, events };
  }, [], ['posts', 'events']);
  const profiles = useProfiles();
  const [tab, setTab] = useState<'all' | PostKind>('all');
  const [creating, setCreating] = useState(false);
  const { busy, run } = useAction();

  if (q.error) return <><PageHead title="الإعلانات" /><ErrorBox error={q.error} onRetry={() => void q.reload()} /></>;
  if (!q.data || !profiles.data) return <><PageHead title="الإعلانات" /><Loading /></>;
  const name = profileNamer(profiles.data);
  const list = q.data.posts.filter((p) => tab === 'all' || p.kind === tab);
  const del = async (p: Post) => {
    if (await askConfirm(`حذف «${p.title}»؟`, { detail: 'يختفي من قسم الأخبار عند الجميع. الإشعار الذي وصل لا يُسحب.', ok: 'حذف', danger: true })) {
      await run(() => backend.deletePost(p.id), 'حُذف');
    }
  };

  return (
    <>
      <PageHead title="الإعلانات والأخبار" sub="إعلانات الشيخ، الوفيات والفواتح (مكان وموعد)، والمناسبات السعيدة — تصل إشعاراً فورياً لكل الأفراد.">
        <Btn className="primary" icon="plus" onClick={() => setCreating(true)}>إعلان جديد</Btn>
      </PageHead>
      <Tabs label="النوع" value={tab} onChange={setTab} options={[
        { key: 'all', label: 'الكل' },
        ...(Object.keys(POST_KIND_TEXT) as PostKind[]).map((k) => ({ key: k, label: POST_KIND_TEXT[k] })),
      ]} />
      {list.length ? (
        <div className="grid wide">
          {list.map((p) => {
            const ev = p.eventId ? q.data!.events.find((e) => e.id === p.eventId) : null;
            return (
              <article key={p.id} className="card post">
                <div className="row between">
                  <span className="row tight">
                    <Pill tone={KIND_TONE[p.kind]}>{POST_KIND_TEXT[p.kind]}</Pill>
                    {p.pinned ? <Pill tone="gold">مثبّت</Pill> : null}
                  </span>
                  <button className="icon-btn" onClick={() => del(p)} disabled={busy} aria-label={`حذف ${p.title}`}><Icon name="trash" size={18} /></button>
                </div>
                <h3>{p.title}</h3>
                {p.body ? <p className="body-text">{p.body}</p> : null}
                {p.place || p.startsAt ? (
                  <dl className="kv small">
                    {p.place ? <><dt>المكان</dt><dd>{p.place}</dd></> : null}
                    {p.startsAt ? <><dt>{p.kind === 'obituary' ? 'تبدأ الفاتحة' : 'الموعد'}</dt><dd>{fmtDateTime(p.startsAt)}</dd></> : null}
                    {p.endsAt ? <><dt>تنتهي</dt><dd>{fmtDateTime(p.endsAt)}</dd></> : null}
                  </dl>
                ) : null}
                {ev ? <div className="small"><Icon name="events" size={15} /> مرتبط بمناسبة «{ev.title}»</div> : null}
                <div className="small dim">{name(p.createdBy)} · {fmtAgo(p.createdAt)}</div>
              </article>
            );
          })}
        </div>
      ) : <div className="card"><Empty icon="posts" title="لا إعلانات" /></div>}
      {creating ? <CreatePost events={q.data.events.filter((e) => e.status === 'published' || e.status === 'draft')} onClose={() => setCreating(false)} /> : null}
    </>
  );
}

function CreatePost({ events, onClose }: { events: { id: string; title: string }[]; onClose: () => void }) {
  const [kind, setKind] = useState<PostKind>('announcement');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [place, setPlace] = useState('');
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [eventId, setEventId] = useState('');
  const [pinned, setPinned] = useState(false);
  const [tried, setTried] = useState(false);
  const { busy, run } = useAction();
  const endBeforeStart = !!(startsAt && endsAt && endsAt < startsAt);
  const save = async () => {
    setTried(true);
    if (!title.trim() || endBeforeStart) return;
    const r = await run(() => backend.createPost({
      kind, title, body, place: place.trim() || null, startsAt: fromDateTimeInput(startsAt), endsAt: fromDateTimeInput(endsAt), eventId: eventId || null, pinned,
    }), 'نُشر ووصل الإشعار للأفراد');
    if (r) onClose();
  };
  return (
    <Modal title="إعلان جديد" onClose={onClose}
      footer={<><Btn className="primary" icon="check" busy={busy} onClick={save}>نشر وإرسال إشعار</Btn><Btn onClick={onClose}>إلغاء</Btn></>}>
      <Segmented label="النوع" value={kind} onChange={setKind} options={(Object.keys(POST_KIND_TEXT) as PostKind[]).map((k) => ({ key: k, label: POST_KIND_TEXT[k] }))} />
      <Field label="العنوان" error={tried && !title.trim() ? 'اكتب العنوان' : null}>
        <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} autoFocus
          placeholder={kind === 'obituary' ? 'انتقل إلى رحمة الله تعالى الحاج …' : kind === 'happy' ? 'مبارك …' : 'اجتماع العشيرة'} />
      </Field>
      <Field label="النص"><textarea className="input" rows={4} value={body} onChange={(e) => setBody(e.target.value)} /></Field>
      {kind !== 'happy' ? (
        <>
          <Field label="المكان (اختياري)"><input className="input" value={place} onChange={(e) => setPlace(e.target.value)} placeholder="مضيف البو عمر" /></Field>
          <div className="form two">
            <Field label={kind === 'obituary' ? 'بداية الفاتحة' : 'الموعد'}><input className="input" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} /></Field>
            <Field label={kind === 'obituary' ? 'نهاية الفاتحة' : 'ينتهي (اختياري)'} error={endBeforeStart ? 'النهاية قبل البداية' : null}><input className="input" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} /></Field>
          </div>
        </>
      ) : null}
      <Field label="ربط بمناسبة (اختياري)" hint={kind === 'obituary' ? 'مثلاً: فاتحة المرحوم ← مناسبة مساهمة العشيرة' : undefined}>
        <select className="input" value={eventId} onChange={(e) => setEventId(e.target.value)}>
          <option value="">— بلا ربط —</option>
          {events.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}
        </select>
      </Field>
      <label className="check"><input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />تثبيت في أعلى الأخبار</label>
    </Modal>
  );
}
