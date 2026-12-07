import { ACCOUNT_STATUS_TEXT, arDigits, BRANCHES, ROLE_TEXT, toLatinDigits, type AccountStatus, type BranchKey, type Profile, type Role } from '@albuomar/shared';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { askConfirm } from '../components/dialog';
import { Icon } from '../components/icons';
import { useProfiles } from '../components/payment';
import { Avatar, Btn, Empty, ErrorBox, Field, Loading, Modal, PageHead, Pill, Tabs, useAction, useToast } from '../components/ui';
import { useMe } from '../lib/auth';
import { backend } from '../lib/backend';
import { fmtAgo } from '../lib/format';
import { useDebounced } from '../lib/hooks';
import { searchMembers } from '../lib/ledger';

type Tab = 'all' | 'staff' | AccountStatus;
const STATUS_TONE: Record<AccountStatus, 'ok' | 'warn' | 'bad' | 'muted'> = { approved: 'ok', pending: 'warn', rejected: 'muted', blocked: 'bad' };

export default function Users() {
  const profiles = useProfiles();
  const me = useMe();
  const [tab, setTab] = useState<Tab>('all');
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [editing, setEditing] = useState<Profile | null>(null);
  const [pin, setPin] = useState<{ p: Profile; pin: string } | null>(null);
  const { busy, run } = useAction();

  if (profiles.error) return <><PageHead title="المستخدمون" /><ErrorBox error={profiles.error} onRetry={() => void profiles.reload()} /></>;
  if (!profiles.data) return <><PageHead title="المستخدمون" /><Loading /></>;
  const all = profiles.data;
  const filtered = all.filter((p) => tab === 'all' || (tab === 'staff' ? p.role !== 'member' : p.status === tab));
  // رقم ← بحث في الهاتف، وإلا بالاسم (بالتوحيد العربي)
  const digits = toLatinDigits(dq).replace(/\D/g, '');
  const list = digits
    ? filtered.filter((p) => p.phone.includes(digits))
    : searchMembers(dq, filtered.map((p, i) => ({ id: i, fullName: p.displayName, p }))).results.map((x) => x.p);
  const count = (s: AccountStatus) => all.filter((p) => p.status === s).length;

  const toggleBlock = async (p: Profile) => {
    const block = p.status !== 'blocked';
    if (await askConfirm(block ? `إيقاف حساب ${p.displayName}؟` : `إعادة تفعيل ${p.displayName}؟`, {
      detail: block ? 'لن يستطيع الدخول للتطبيق. بياناته ومستحقاته تبقى كما هي.' : 'يعود يدخل التطبيق برمزه الحالي.', ok: block ? 'إيقاف' : 'تفعيل', danger: block,
    })) await run(() => backend.setAccountStatus(p.id, block ? 'blocked' : 'approved'), block ? 'أُوقف الحساب' : 'فُعّل الحساب');
  };
  const reset = async (p: Profile) => {
    if (!(await askConfirm(`إعادة تعيين رمز ${p.displayName}؟`, { detail: 'يُلغى الرمز الحالي ويظهر لك رمز جديد مرة واحدة لتبلغه به.', ok: 'رمز جديد' }))) return;
    const newPin = await run(() => backend.resetPin(p.id));
    if (newPin) setPin({ p, pin: newPin });
  };

  return (
    <>
      <PageHead title="المستخدمون" sub="حسابات التطبيق: الأدوار ونطاق مسؤولي الأسر، الإيقاف، إعادة تعيين الرمز، ونسخة التطبيق عند كل فرد." />
      <div className="toolbar">
        <Tabs label="تصفية الحسابات" value={tab} onChange={setTab} options={[
          { key: 'all', label: 'الكل' },
          { key: 'staff', label: 'المسؤولون' },
          { key: 'pending', label: 'بانتظار', count: count('pending') },
          { key: 'blocked', label: 'موقوفون', count: count('blocked') },
          { key: 'rejected', label: 'مرفوضون' },
        ]} />
        <label className="search"><Icon name="search" size={18} /><span className="sr-only">بحث</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="الاسم أو رقم الهاتف…" /></label>
      </div>
      <div className="table-wrap">
        <table>
          <thead><tr><th>الحساب</th><th>الهاتف</th><th>الدور</th><th>الحالة</th><th>آخر ظهور</th><th>النسخة</th><th /></tr></thead>
          <tbody>
            {list.map((p) => {
              const self = p.id === me.id;
              const ownerLocked = p.role === 'owner' && me.role !== 'owner';
              return (
                <tr key={p.id}>
                  <td>
                    <span className="row tight">
                      <Avatar name={p.displayName} url={p.avatarUrl} size={32} />
                      <span>
                        <b>{p.displayName}</b>{self ? <span className="small dim"> (أنت)</span> : null}
                        <span className="cell-sub">{p.memberId ? <>رقم القائمة <bdi>{arDigits(p.memberId)}</bdi></> : 'ليس ضمن البالغين'}</span>
                      </span>
                    </span>
                  </td>
                  <td><bdi dir="ltr" className="num small">{p.phone}</bdi></td>
                  <td>{p.role === 'member' ? <span className="dim">{ROLE_TEXT[p.role]}</span> : <Pill tone={p.role === 'owner' ? 'gold' : 'accent'}>{ROLE_TEXT[p.role]}</Pill>}</td>
                  <td><Pill tone={STATUS_TONE[p.status]}>{ACCOUNT_STATUS_TEXT[p.status]}</Pill></td>
                  <td className="small">{fmtAgo(p.lastSeenAt)}</td>
                  <td className="small"><bdi dir="ltr">{p.appVersion ?? '—'}</bdi></td>
                  <td className="actions">
                    {p.status === 'pending' ? <Link className="btn sm soft" to="/requests">مراجعة الطلب</Link> : null}
                    {p.status === 'approved' || p.status === 'blocked' ? <>
                      <button className="btn sm ghost" disabled={self || ownerLocked} onClick={() => setEditing(p)}>الدور</button>
                      <button className="btn sm ghost" disabled={busy} onClick={() => reset(p)}><Icon name="key" size={15} />الرمز</button>
                      <button className={`btn sm ${p.status === 'blocked' ? 'soft' : 'ghost'}`} disabled={self || ownerLocked || busy} onClick={() => toggleBlock(p)}>{p.status === 'blocked' ? 'تفعيل' : 'إيقاف'}</button>
                    </> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!list.length ? <Empty title="لا حسابات هنا" /> : null}
        <div className="table-foot"><span><bdi>{arDigits(list.length)}</bdi> حساباً</span><span>المعتمدون <bdi>{arDigits(count('approved'))}</bdi></span></div>
      </div>
      {editing ? <RoleModal p={editing} meRole={me.role} onClose={() => setEditing(null)} /> : null}
      {pin ? <PinModal name={pin.p.displayName} phone={pin.p.phone} pin={pin.pin} onClose={() => setPin(null)} /> : null}
    </>
  );
}

function RoleModal({ p, meRole, onClose }: { p: Profile; meRole: Role; onClose: () => void }) {
  const [role, setRole] = useState<Role>(p.role);
  const [scope, setScope] = useState<BranchKey[]>([]);
  const { busy, run } = useAction();
  const roles: Role[] = meRole === 'owner' ? ['owner', 'admin', 'treasurer', 'collector', 'member'] : ['admin', 'treasurer', 'collector', 'member'];
  const save = async () => {
    if (role === 'owner' && !(await askConfirm(`جعل ${p.displayName} شيخاً (مالكاً)؟`, { detail: 'يصير له كل الصلاحيات بما فيها تعيين الأدوار.', ok: 'نعم', danger: true }))) return;
    const r = await run(async () => { await backend.setRole(p.id, role, role === 'collector' ? scope : undefined); return true; }, 'حُفظ الدور');
    if (r) onClose();
  };
  return (
    <Modal title={`دور ${p.displayName}`} size="sm" onClose={onClose}
      footer={<><Btn className="primary" icon="check" busy={busy} onClick={save} disabled={role === 'collector' && !scope.length}>حفظ</Btn><Btn onClick={onClose}>إلغاء</Btn></>}>
      <Field label="الدور">
        <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)} autoFocus>
          {roles.map((r) => <option key={r} value={r}>{ROLE_TEXT[r]}</option>)}
        </select>
      </Field>
      <dl className="kv small">
        <dt>الشيخ والمدير</dt><dd>كل شيء، ومنه الإعدادات والأدوار</dd>
        <dt>أمين الصندوق</dt><dd>المناسبات والدفعات والمصروفات</dd>
        <dt>مسؤول أسرة</dt><dd>يسجل دفعات فرعه ويذكّرهم (من التطبيق)</dd>
        <dt>فرد</dt><dd>يرى ما عليه فقط</dd>
      </dl>
      {role === 'collector' ? (
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 8 }}>
          <legend className="field-label" style={{ marginBottom: 8 }}>نطاقه (الفروع التي يجمع منها)</legend>
          {(Object.keys(BRANCHES) as BranchKey[]).map((b) => (
            <label key={b} className="check"><input type="checkbox" checked={scope.includes(b)} onChange={(e) => setScope((s) => e.target.checked ? [...s, b] : s.filter((x) => x !== b))} />{BRANCHES[b].title}</label>
          ))}
          {p.role === 'collector' ? <span className="field-hint">اختر النطاق من جديد — يستبدل النطاق الحالي.</span> : null}
        </fieldset>
      ) : null}
    </Modal>
  );
}

function PinModal({ name, phone, pin, onClose }: { name: string; phone: string; pin: string; onClose: () => void }) {
  const toast = useToast();
  const copy = async () => {
    try { await navigator.clipboard.writeText(pin); toast('نُسخ الرمز'); } catch { toast('تعذّر النسخ — اكتبه يدوياً', true); }
  };
  return (
    <Modal title="الرمز الجديد" size="sm" onClose={onClose} footer={<><Btn className="primary" onClick={onClose}>تم، أبلغته</Btn><Btn icon="download" onClick={copy}>نسخ</Btn></>}>
      <p>الرمز الجديد لـ<b>{name}</b> (<bdi dir="ltr">{phone}</bdi>):</p>
      <div className="pin-reveal" aria-live="polite">{pin}</div>
      <p className="note warn"><Icon name="alert" size={18} />يظهر الآن مرة واحدة فقط. أبلغه به مباشرة، ويستطيع تغييره من التطبيق.</p>
    </Modal>
  );
}
