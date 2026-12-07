import { arDigits, BRANCHES, type ConversationKind } from '@albuomar/shared';
import { useEffect, useRef, useState } from 'react';
import { askConfirm } from '../components/dialog';
import { Icon } from '../components/icons';
import { Empty, ErrorBox, Loading, PageHead, Pill, useAction } from '../components/ui';
import { backend } from '../lib/backend';
import { fmtAgo, fmtDateTime } from '../lib/format';
import { useQuery } from '../lib/hooks';

const KIND_TEXT: Record<ConversationKind, string> = { announcements: 'قناة الإعلانات', tribe: 'العشيرة كلها', branch: 'فرع', group: 'مجموعة', direct: 'خاص' };

export default function Chat() {
  const convs = useQuery(() => backend.listConversations(), [], ['chat']);
  const people = useQuery(() => backend.directory(), [], ['profiles']);
  const [sel, setSel] = useState<string | null>(null);
  useEffect(() => { if (!sel && convs.data?.[0]) setSel(convs.data[0].id); }, [convs.data, sel]);

  if (convs.error) return <><PageHead title="الدردشة" /><ErrorBox error={convs.error} onRetry={() => void convs.reload()} /></>;
  if (!convs.data || !people.data) return <><PageHead title="الدردشة" /><Loading /></>;
  const names = new Map(people.data.map((p) => [p.id, p.displayName]));
  const current = convs.data.find((c) => c.id === sel) ?? null;

  return (
    <>
      <PageHead title="الدردشة" sub="إشراف: قراءة المحادثات العامة وحذف ما يخالف. الرسائل الخاصة لا تظهر هنا." />
      <div className="card flush chat">
        <div className="chat-list" role="listbox" aria-label="المحادثات">
          {convs.data.map((c) => (
            <button key={c.id} role="option" aria-selected={c.id === sel} className={c.id === sel ? 'on' : ''} onClick={() => setSel(c.id)}>
              <span className="row between" style={{ flexWrap: 'nowrap' }}>
                <b>{c.title}</b>
                <span className="xs dim">{c.last ? fmtAgo(c.last.createdAt) : ''}</span>
              </span>
              <span className="xs dim">{KIND_TEXT[c.kind]}{c.branch ? ` · ${BRANCHES[c.branch].short}` : ''} · <bdi>{arDigits(c.size)}</bdi> عضواً</span>
              <span className="last">{c.last ? (c.last.deletedAt ? 'رسالة محذوفة' : `${names.get(c.last.senderId) ?? ''}: ${c.last.body}`) : 'لا رسائل'}</span>
            </button>
          ))}
        </div>
        {current ? <Messages key={current.id} conversationId={current.id} names={names} readOnly={current.readOnly} /> : <Empty icon="chat" title="اختر محادثة" />}
      </div>
    </>
  );
}

function Messages({ conversationId, names, readOnly }: { conversationId: string; names: Map<string, string>; readOnly: boolean }) {
  const q = useQuery(() => backend.listMessages(conversationId), [conversationId], ['chat']);
  const { busy, run } = useAction();
  const end = useRef<HTMLDivElement>(null);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [q.data?.length]);
  if (q.error) return <div className="chat-msgs"><ErrorBox error={q.error} /></div>;
  if (!q.data) return <div className="chat-msgs"><Loading /></div>;
  const del = async (id: string, sender: string) => {
    if (await askConfirm('حذف هذه الرسالة؟', { detail: `من ${sender}. تظهر للجميع «رسالة محذوفة».`, ok: 'حذف', danger: true })) await run(() => backend.deleteMessage(id), 'حُذفت الرسالة');
  };
  return (
    <div className="chat-msgs" aria-live="polite">
      {readOnly ? <div className="row" style={{ justifyContent: 'center' }}><Pill tone="gold">قناة للمسؤولين فقط — الأفراد يقرؤون</Pill></div> : null}
      {q.data.map((m) => {
        const sender = names.get(m.senderId) ?? 'عضو';
        return (
          <div key={m.id} className={`msg${m.deletedAt ? ' deleted' : ''}`}>
            <div className="msg-head"><b>{sender}</b></div>
            <div className="msg-body">{m.deletedAt ? 'رسالة محذوفة' : m.kind === 'voice' ? '🎤 رسالة صوتية' : m.kind === 'image' ? 'صورة' : m.body}</div>
            <div className="msg-foot">
              <span>{fmtDateTime(m.createdAt)}{Object.keys(m.reactions).length ? ` · ${Object.entries(m.reactions).map(([e, ids]) => `${e} ${arDigits(ids.length)}`).join(' ')}` : ''}</span>
              {!m.deletedAt ? <button className="btn sm ghost" disabled={busy} onClick={() => del(m.id, sender)} aria-label={`حذف رسالة ${sender}`}><Icon name="trash" size={15} />حذف</button> : null}
            </div>
          </div>
        );
      })}
      {!q.data.length ? <Empty icon="chat" title="لا رسائل" /> : null}
      <div ref={end} />
    </div>
  );
}
