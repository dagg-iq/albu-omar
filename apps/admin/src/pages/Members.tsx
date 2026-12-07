import { arDigits, BRANCHES, MEMBER_STATUS_TEXT, type BranchKey, type MemberStatus } from '@albuomar/shared';
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../components/icons';
import { MemberDrawer, WEIGHTS, weightText } from '../components/MemberDrawer';
import { MemberPicker } from '../components/MemberPicker';
import { useProfiles } from '../components/payment';
import { Btn, Empty, ErrorBox, Field, Loading, Modal, Money, PageHead, Pill, useAction } from '../components/ui';
import { backend } from '../lib/backend';
import { useDebounced } from '../lib/hooks';
import { searchMembers, useLedger, type Ledger } from '../lib/ledger';

type Reg = 'all' | 'yes' | 'no';

export default function Members() {
  const ledger = useLedger();
  const profiles = useProfiles();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [branch, setBranch] = useState<BranchKey | 'all'>('all');
  const [status, setStatus] = useState<MemberStatus | 'all'>('all');
  const reg = (params.get('registered') as Reg | null) ?? 'all';
  const [owing, setOwing] = useState(false);
  const [adding, setAdding] = useState(false);
  const open = params.get('member') ? Number(params.get('member')) : null;
  const setParam = (k: string, v: string | null) => {
    const p = new URLSearchParams(params);
    if (v === null) p.delete(k); else p.set(k, v);
    setParams(p, { replace: k !== 'member' });
  };

  const accountOf = useMemo(() => {
    const map = new Map<number, { phone: string; approved: boolean }>();
    for (const p of profiles.data ?? []) if (p.memberId !== null && p.status !== 'rejected') map.set(p.memberId, { phone: p.phone, approved: p.status === 'approved' });
    return map;
  }, [profiles.data]);

  const { rows, fuzzy } = useMemo(() => {
    if (!ledger.data) return { rows: [], fuzzy: false };
    const base = ledger.data.members.filter((m) =>
      (branch === 'all' || m.branch === branch) &&
      (status === 'all' || m.status === status) &&
      (reg === 'all' || (reg === 'yes') === !!accountOf.get(m.id)?.approved) &&
      (!owing || (ledger.data!.statements.get(m.id)?.outstanding ?? 0) > 0));
    const r = searchMembers(dq, base);
    return { rows: r.results, fuzzy: r.fuzzy };
  }, [ledger.data, dq, branch, status, reg, owing, accountOf]);

  const err = ledger.error ?? profiles.error;
  if (err) return <><PageHead title="الأفراد" /><ErrorBox error={err} onRetry={() => { void ledger.reload(); void profiles.reload(); }} /></>;
  if (!ledger.data || !profiles.data) return <><PageHead title="الأفراد" /><Loading /></>;
  const l = ledger.data;
  const active = l.members.filter((m) => m.status === 'active').length;
  const totalOut = rows.reduce((a, m) => a + (l.statements.get(m.id)?.outstanding ?? 0), 0);

  return (
    <>
      <PageHead title="الأفراد" sub={<>قائمة البالغين: <bdi>{arDigits(active)}</bdi> فعّالاً من <bdi>{arDigits(l.members.length)}</bdi> اسماً، في أربعة فروع.</>}>
        <Btn className="primary" icon="plus" onClick={() => setAdding(true)}>إضافة بالغ</Btn>
      </PageHead>

      <div className="toolbar" role="search">
        <label className="search">
          <Icon name="search" size={18} />
          <span className="sr-only">بحث</span>
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث بالاسم أو رقم القائمة…" />
        </label>
        <select className="input" value={branch} onChange={(e) => setBranch(e.target.value as BranchKey | 'all')} aria-label="الفرع">
          <option value="all">كل الفروع</option>
          {(Object.keys(BRANCHES) as BranchKey[]).map((b) => <option key={b} value={b}>{BRANCHES[b].title}</option>)}
        </select>
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value as MemberStatus | 'all')} aria-label="الحالة">
          <option value="all">كل الحالات</option>
          {(Object.keys(MEMBER_STATUS_TEXT) as MemberStatus[]).map((s) => <option key={s} value={s}>{MEMBER_STATUS_TEXT[s]}</option>)}
        </select>
        <select className="input" value={reg} onChange={(e) => setParam('registered', e.target.value === 'all' ? null : e.target.value)} aria-label="التسجيل في التطبيق">
          <option value="all">مسجّل وغير مسجّل</option>
          <option value="yes">المسجّلون في التطبيق</option>
          <option value="no">غير المسجّلين</option>
        </select>
        <label className="check"><input type="checkbox" checked={owing} onChange={(e) => setOwing(e.target.checked)} />عليه متبقٍ</label>
      </div>
      {fuzzy ? <p className="note info"><Icon name="search" size={18} />لا يوجد اسم مطابق تماماً لـ«{dq}» — هذه أقرب الأسماء.</p> : null}

      <div className="table-wrap">
        <table>
          <thead>
            <tr><th>رقم</th><th>الاسم</th><th>الأب</th><th>الفرع</th><th>مسجّل؟</th><th>الهاتف</th><th className="n">المتبقي عليه</th></tr>
          </thead>
          <tbody>
            {rows.map((m) => {
              const st = l.statements.get(m.id);
              const acc = accountOf.get(m.id);
              const father = m.fatherId ? l.memberById.get(m.fatherId) : null;
              return (
                <tr key={m.id} className="clickable" onClick={() => setParam('member', String(m.id))}>
                  <td className="no"><bdi>{arDigits(m.id)}</bdi></td>
                  <td>
                    <button className="link-btn" onClick={(e) => { e.stopPropagation(); setParam('member', String(m.id)); }}>{m.fullName}</button>
                    {m.status !== 'active' ? <> <Pill tone={m.status === 'deceased' ? 'muted' : 'bad'}>{MEMBER_STATUS_TEXT[m.status]}</Pill></> : null}
                    {m.defaultWeight === 0 ? <> <Pill tone="gold">معفى دائماً</Pill></> : null}
                  </td>
                  <td className="dim">{father ? father.fullName.split(' ').slice(0, 2).join(' ') : '—'}</td>
                  <td className="small">{BRANCHES[m.branch].short}</td>
                  <td>{acc?.approved ? <Pill tone="ok">مسجّل</Pill> : acc ? <Pill tone="warn">بانتظار</Pill> : <span className="faint">—</span>}</td>
                  <td>{acc ? <bdi dir="ltr" className="num small">{acc.phone}</bdi> : <span className="faint">—</span>}</td>
                  <td className="n">
                    {st?.outstanding ? <b className="bad-text"><Money n={st.outstanding} /></b> : st?.credit ? <span className="ok-text small">رصيد <Money n={st.credit} /></span> : <span className="faint">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length ? <Empty title="لا نتائج">جرّب كلمة أخرى أو أزل بعض عوامل التصفية.</Empty> : null}
        <div className="table-foot">
          <span>المعروض: <bdi>{arDigits(rows.length)}</bdi> فرداً</span>
          <span>المتبقي على المعروضين: <Money n={totalOut} /></span>
        </div>
      </div>

      {open !== null && l.memberById.has(open) ? <MemberDrawer ledger={l} memberId={open} profiles={profiles.data} onClose={() => setParam('member', null)} /> : null}
      {adding ? <AddMember ledger={l} onClose={(id) => { setAdding(false); if (id) setParam('member', String(id)); }} /> : null}
    </>
  );
}

function AddMember({ ledger, onClose }: { ledger: Ledger; onClose: (id?: number) => void }) {
  const [fullName, setFullName] = useState('');
  const [fatherId, setFatherId] = useState<number | null>(null);
  const [branch, setBranch] = useState<BranchKey>('khalil');
  const [weight, setWeight] = useState(1);
  const [notes, setNotes] = useState('');
  const { busy, run } = useAction();
  const father = fatherId ? ledger.memberById.get(fatherId) : null;
  // اقتراح الاسم من الأب: «X» + اسم الأب وجده
  const suggestion = father ? father.fullName.split(' ').slice(0, 2).join(' ') : '';

  const save = async () => {
    const m = await run(() => backend.addMember({ fullName, fatherId, branch: father?.branch ?? branch, defaultWeight: weight, notes: notes.trim() || null }), 'أُضيف البالغ إلى القائمة');
    if (m) onClose(m.id);
  };

  return (
    <Modal title="إضافة بالغ جديد" onClose={() => onClose()}
      footer={<><Btn className="primary" icon="check" busy={busy} onClick={save}>إضافة</Btn><Btn onClick={() => onClose()}>إلغاء</Btn></>}>
      <p className="dim small">من بلغ من أبناء العشيرة يُضاف هنا، فيدخل في المناسبات الجديدة ويستطيع التسجيل في التطبيق.</p>
      <Field label="الأب" hint="اختر الأب من القائمة ليُحدَّد الفرع تلقائياً">
        <MemberPicker members={ledger.members} value={fatherId} label="الأب" autoFocus
          onChange={(id) => {
            setFatherId(id);
            const f = id ? ledger.memberById.get(id) : null;
            if (f) setBranch(f.branch);
          }} />
      </Field>
      <Field label="الاسم الثلاثي" hint={suggestion ? `مثال: «محمد ${suggestion}» — اكتب اسمه في البداية` : 'الاسم، الأب، الجد'}>
        <input className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} />
      </Field>
      <div className="form two">
        <Field label="الفرع" hint={father ? 'من فرع الأب' : undefined}>
          <select className="input" value={father?.branch ?? branch} onChange={(e) => setBranch(e.target.value as BranchKey)} disabled={!!father}>
            {(Object.keys(BRANCHES) as BranchKey[]).map((b) => <option key={b} value={b}>{BRANCHES[b].title}</option>)}
          </select>
        </Field>
        <Field label="الوزن الافتراضي">
          <select className="input" value={weight} onChange={(e) => setWeight(Number(e.target.value))}>
            {WEIGHTS.map((w) => <option key={w} value={w}>{weightText(w)}</option>)}
          </select>
        </Field>
      </div>
      <Field label="ملاحظات (للمسؤول)"><input className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></Field>
    </Modal>
  );
}
