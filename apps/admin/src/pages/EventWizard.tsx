import {
  allocate, amountInWords, arDigits, BRANCHES, DuesError, formatIQD, groupThousands, parseAmount, ROUNDING_STEPS,
  type Allocation, type AppEvent, type BranchKey, type EventDraft, type EventMethod, type EventMode, type Member, type PublishParticipant,
} from '@albuomar/shared';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { askConfirm } from '../components/dialog';
import { Icon } from '../components/icons';
import { WEIGHTS, weightText } from '../components/MemberDrawer';
import { Btn, Empty, ErrorBox, Field, Loading, Money, PageHead, Pill, Segmented, useAction } from '../components/ui';
import { backend } from '../lib/backend';
import { daysUntil, fmtDate, fromDateInput, toDateInput } from '../lib/format';
import { useDebounced, useQuery } from '../lib/hooks';
import { modeText } from '../lib/events';
import { searchMembers } from '../lib/ledger';

const STEPS = ['النص والموعد', 'المبلغ والطريقة', 'المشاركون والأوزان', 'معاينة الحصص', 'المراجعة والنشر'] as const;
type Scope = 'all' | 'branches' | 'custom';
interface Override { weight: number; reason: string }

interface Form {
  title: string; body: string; beneficiary: string; deadline: string; confidential: boolean;
  mode: EventMode; method: EventMethod; amountText: string; step: number;
  scope: Scope; branches: BranchKey[]; picked: number[]; overrides: Record<number, Override>;
}

const defaultReason = (m: Member) => (m.defaultWeight === 0 ? 'معفى دائماً' : m.defaultWeight !== 1 ? 'وزن افتراضي' : '');

export default function EventWizard() {
  const { id: draftId } = useParams();
  const q = useQuery(async () => {
    const [members, settings, events] = await Promise.all([backend.listMembers(), backend.settings(), draftId ? backend.listEvents() : Promise.resolve([] as AppEvent[])]);
    return { members: members.filter((m) => m.status === 'active'), settings, draft: draftId ? events.find((e) => e.id === draftId) ?? null : null };
  }, [draftId]);
  const title = draftId ? 'إكمال المسودة ونشرها' : 'مناسبة جديدة';
  if (q.error) return <><PageHead title={title} /><ErrorBox error={q.error} onRetry={() => void q.reload()} /></>;
  if (!q.data) return <><PageHead title={title} /><Loading /></>;
  if (draftId && !q.data.draft) return <><PageHead title={title} /><div className="card"><Empty icon="events" title="المسودة غير موجودة"><Link to="/events">العودة للمناسبات</Link></Empty></div></>;
  if (q.data.draft && q.data.draft.status !== 'draft') return <><PageHead title={title} /><div className="card"><Empty icon="events" title="نُشرت هذه المناسبة مسبقاً"><Link to={`/events/${q.data.draft.id}`}>فتح المناسبة</Link></Empty></div></>;
  return <Wizard key={draftId ?? 'new'} members={q.data.members} defaultStep={q.data.settings.defaultStep} draft={q.data.draft} title={title} />;
}

function Wizard({ members, defaultStep, draft, title }: { members: Member[]; defaultStep: number; draft: AppEvent | null; title: string }) {
  const navigate = useNavigate();
  const [step, setStep] = useState(0);
  const [reached, setReached] = useState(0);
  const [tried, setTried] = useState<Record<number, boolean>>({});
  const [savedId, setSavedId] = useState<string | null>(draft?.id ?? null);
  const { busy, run } = useAction();
  const [f, setF] = useState<Form>(() => ({
    title: draft?.title ?? '', body: draft?.body ?? '', beneficiary: draft?.beneficiary ?? '', deadline: toDateInput(draft?.deadline ?? null),
    confidential: draft?.confidential ?? false, mode: draft?.mode ?? 'per_person', method: draft?.method ?? 'round_up',
    amountText: draft ? String(draft.amount) : '', step: draft?.step ?? defaultStep,
    scope: 'all', branches: [], picked: [], overrides: {},
  }));
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  const amount = parseAmount(f.amountText);
  const inScope = useMemo(() => {
    if (f.scope === 'all') return members;
    if (f.scope === 'branches') return members.filter((m) => f.branches.includes(m.branch));
    const s = new Set(f.picked);
    return members.filter((m) => s.has(m.id));
  }, [members, f.scope, f.branches, f.picked]);
  const participants = useMemo(() => inScope.map((m) => {
    const o = f.overrides[m.id];
    return { member: m, weight: o?.weight ?? m.defaultWeight, reason: o?.reason ?? defaultReason(m) };
  }), [inScope, f.overrides]);

  const preview = useMemo((): { alloc: Allocation | null; error: string | null } => {
    if (!amount) return { alloc: null, error: 'اكتب المبلغ أولاً.' };
    if (!participants.length) return { alloc: null, error: 'لم تختر أي مشارك.' };
    const parts = participants.map((p) => ({ id: p.member.id, weight: p.weight }));
    try {
      const alloc = f.mode === 'per_person'
        ? allocate({ mode: 'perPerson', amount, step: f.step, participants: parts })
        : allocate({ mode: 'total', method: f.method === 'exact' ? 'exact' : 'roundUp', amount, step: f.step, participants: parts });
      return { alloc, error: null };
    } catch (e) {
      if (!(e instanceof DuesError)) throw e;
      const msg: Record<DuesError['code'], string> = {
        not_multiple: `المجموع ${formatIQD(amount)} لا يُقسم بالضبط على فئة ${groupThousands(f.step)}. اختر «تقريب للأعلى» أو اجعل المجموع ${formatIQD(Math.ceil(amount / f.step) * f.step)}.`,
        no_payers: 'لا يوجد أي دافع: كل المشاركين معفون (الوزن ٠).',
        bad_amount: 'المبلغ غير صحيح أو كبير جداً.',
        bad_step: 'فئة التقريب غير صحيحة.',
        bad_weight: 'أحد الأوزان غير صالح (يُقبل من ٠ إلى ١٠٠ بمنزلتين عشريتين).',
        duplicate: 'يوجد مشارك مكرر.',
      };
      return { alloc: null, error: msg[e.code] };
    }
  }, [amount, participants, f.mode, f.method, f.step]);

  const warnings = useMemo(() => {
    const w: string[] = [];
    const noReason = participants.filter((p) => p.weight === 0 && !p.reason.trim()).length;
    if (noReason) w.push(`${arDigits(noReason)} معفى بلا سبب مكتوب — يُفضّل كتابة السبب (يراه المعفى في التطبيق).`);
    if (f.deadline && daysUntil(fromDateInput(f.deadline)!) < 0) w.push('آخر موعد في الماضي.');
    if (amount && f.mode === 'per_person' && amount % f.step) w.push(`المبلغ ليس من مضاعفات ${groupThousands(f.step)}: سيُقرَّب للأعلى إلى ${formatIQD(Math.ceil(amount / f.step) * f.step)} لكل فرد.`);
    if (preview.alloc && preview.alloc.surplus > 0) w.push(`التقريب للأعلى يجمع ${formatIQD(preview.alloc.surplus)} زيادة على المطلوب، تذهب للصندوق.`);
    return w;
  }, [participants, f.deadline, f.mode, f.step, amount, preview.alloc]);

  const stepError = (i: number): string | null => {
    if (i === 0) return f.title.trim() ? null : 'اكتب عنوان المناسبة';
    if (i === 1) return amount && amount > 0 ? null : 'اكتب مبلغاً صحيحاً بالدينار';
    if (i === 2) return participants.length ? null : 'اختر المشاركين';
    if (i === 3) return preview.error;
    return null;
  };
  const go = (to: number) => {
    for (let i = 0; i < to; i++) {
      if (stepError(i)) { setTried((t) => ({ ...t, [i]: true })); setStep(i); return; }
    }
    setStep(to);
    setReached((r) => Math.max(r, to));
    window.scrollTo({ top: 0 });
  };

  const draftInput = (): EventDraft => ({
    title: f.title.trim(), body: f.body.trim(), mode: f.mode, method: f.mode === 'per_person' ? 'exact' : f.method, amount: amount ?? 0, step: f.step,
    deadline: fromDateInput(f.deadline), beneficiary: f.beneficiary.trim() || null, confidential: f.confidential,
  });
  const saveDraft = async (): Promise<string | undefined> => {
    const d = draftInput();
    if (savedId) return (await backend.updateEvent(savedId, d)).id;
    const e = await backend.createEvent(d);
    setSavedId(e.id);
    return e.id;
  };
  const onSaveDraft = async () => {
    if (stepError(0)) { go(0); return; }
    if (!amount) { setTried((t) => ({ ...t, 1: true })); setStep(1); return; }
    const id = await run(saveDraft, 'حُفظت المسودة');
    if (id) navigate('/events');
  };
  const publish = async () => {
    for (let i = 0; i < 4; i++) if (stepError(i)) { go(i); return; }
    const a = preview.alloc!;
    const ok = await askConfirm(`نشر «${f.title.trim()}»؟`, {
      detail: <>يقع على <bdi>{arDigits(a.payers)}</bdi> فرداً بمجموع <Money n={a.total} />، ويصل لكل فرد إشعار بمبلغه. <b>المبالغ لا تُعدّل بعد النشر.</b></>,
      ok: 'نشر الآن',
    });
    if (!ok) return;
    const parts: PublishParticipant[] = participants.map((p) => ({ memberId: p.member.id, weight: p.weight, exemptReason: p.reason.trim() || null }));
    const ev = await run(async () => {
      const id = await saveDraft();
      return backend.publishEvent(id!, parts);
    }, 'نُشرت المناسبة ووصل الإشعار للأفراد');
    if (ev) navigate(`/events/${ev.id}`);
  };

  return (
    <>
      <PageHead title={title} sub={draft ? `المسودة «${draft.title}»` : 'خمس خطوات: النص ← المبلغ ← المشاركون ← المعاينة ← النشر.'}>
        <Link to="/events" className="btn ghost">إلغاء</Link>
        <Btn busy={busy} icon="edit" onClick={onSaveDraft}>حفظ كمسودة</Btn>
      </PageHead>
      <div className="wizard">
        <ol className="steps" aria-label="خطوات المعالج">
          {STEPS.map((s, i) => (
            <li key={s} className={`${i === step ? 'on' : ''}${i < step || i <= reached && i !== step ? ' done' : ''}`}>
              <button type="button" onClick={() => go(i)} disabled={i > reached + 1} aria-current={i === step ? 'step' : undefined}>
                <span className="no">{i < step ? <Icon name="check" size={15} /> : arDigits(i + 1)}</span>{s}
              </button>
            </li>
          ))}
        </ol>
        <section className="card stack lg" aria-label={STEPS[step]}>
          <h2>{STEPS[step]}</h2>
          {step === 0 ? <StepText f={f} set={set} tried={!!tried[0]} /> : null}
          {step === 1 ? <StepAmount f={f} set={set} amount={amount} tried={!!tried[1]} payers={participants.filter((p) => p.weight > 0).length} /> : null}
          {step === 2 ? <StepParticipants f={f} setF={setF} members={members} participants={participants} tried={!!tried[2]} /> : null}
          {step === 3 ? <StepPreview f={f} amount={amount} preview={preview} warnings={warnings} participants={participants} /> : null}
          {step === 4 ? <StepReview f={f} amount={amount} preview={preview} warnings={warnings} participants={participants} onEdit={go} /> : null}
          <div className="wizard-nav">
            <div>{step > 0 ? <Btn icon="back" onClick={() => go(step - 1)}>السابق</Btn> : null}</div>
            {step < STEPS.length - 1
              ? <Btn className="primary" onClick={() => go(step + 1)}>التالي: {STEPS[step + 1]}<Icon name="next" size={18} /></Btn>
              : <Btn className="primary lg" icon="check" busy={busy} onClick={publish} disabled={!!preview.error}>نشر المناسبة</Btn>}
          </div>
        </section>
      </div>
    </>
  );
}

type SetF = <K extends keyof Form>(k: K, v: Form[K]) => void;
type Part = { member: Member; weight: number; reason: string };

function StepText({ f, set, tried }: { f: Form; set: SetF; tried: boolean }) {
  return (
    <div className="form two">
      <Field label="عنوان المناسبة" wide error={tried && !f.title.trim() ? 'اكتب عنوان المناسبة' : null} hint="مثل: فاتحة المرحوم الحاج فلان، دية — قضية صلح، مساعدة زواج">
        <input className="input" value={f.title} onChange={(e) => set('title', e.target.value)} autoFocus maxLength={120} />
      </Field>
      <Field label="النص" wide hint="يكتبه الشيخ كما يريد: التفاصيل، الدعاء، مكان الاستلام…">
        <textarea className="input" rows={5} value={f.body} onChange={(e) => set('body', e.target.value)} />
      </Field>
      <Field label="لمن يُجمع (اختياري)"><input className="input" value={f.beneficiary} onChange={(e) => set('beneficiary', e.target.value)} placeholder="أهل المرحوم، لجنة الصلح…" /></Field>
      <Field label="آخر موعد للدفع (اختياري)" hint="يُذكَّر من لم يدفع قبله تلقائياً">
        <input className="input" type="date" value={f.deadline} onChange={(e) => set('deadline', e.target.value)} />
      </Field>
      <label className="check-card wide-col">
        <input type="checkbox" checked={f.confidential} onChange={(e) => set('confidential', e.target.checked)} />
        <span><b>مناسبة سرية</b><span className="cell-sub">يرى الفرد العنوان ومبلغه فقط، لا النص ولا الجهة (مثل الفصل العشائري).</span></span>
      </label>
    </div>
  );
}

function StepAmount({ f, set, amount, tried, payers }: { f: Form; set: SetF; amount: number | null; tried: boolean; payers: number }) {
  return (
    <div className="stack lg">
      <Segmented label="طريقة التوزيع" value={f.mode} onChange={(v) => set('mode', v)} options={[
        { key: 'per_person', label: 'على كل فرد', hint: 'مبلغ ثابت يقع على كل بالغ (×الوزن)' },
        { key: 'total', label: 'مجموع يُقسم', hint: 'مبلغ كلي يُقسم على المشاركين' },
      ]} />
      <div className="form two">
        <Field label={f.mode === 'per_person' ? 'المبلغ على كل فرد' : 'المجموع المطلوب'}
          error={tried && !amount ? 'اكتب مبلغاً صحيحاً بالدينار' : null}
          hint={amount ? <span className="words">{amountInWords(amount)}</span> : 'يُقبل: ١٠٠٠٠، ١٠٬٠٠٠، ١٠ ألف، ٢٥ مليون'}>
          <input className="input num-input" inputMode="numeric" value={f.amountText} onChange={(e) => set('amountText', e.target.value)} autoFocus aria-invalid={tried && !amount} />
        </Field>
        <Field label="فئة التقريب" hint="أصغر فئة متداولة في العراق ٢٥٠ دينار">
          <select className="input" value={f.step} onChange={(e) => set('step', Number(e.target.value))}>
            {ROUNDING_STEPS.map((s) => <option key={s} value={s}>لأقرب {formatIQD(s)}</option>)}
          </select>
        </Field>
      </div>
      {f.mode === 'total' ? (
        <Segmented label="طريقة القسمة" value={f.method} onChange={(v) => set('method', v)} options={[
          { key: 'round_up', label: 'تقريب للأعلى', hint: 'حصص متساوية مقرّبة، والفائض يذهب للصندوق' },
          { key: 'exact', label: 'بالضبط', hint: 'المجموع يساوي المطلوب تماماً (قد تختلف الحصص بفئة واحدة)' },
        ]} />
      ) : null}
      {amount && f.mode === 'total' && payers ? (
        <p className="note info"><Icon name="alert" size={18} />تقريباً <Money n={Math.ceil(amount / payers)} /> على كل فرد من <bdi>{arDigits(payers)}</bdi> دافعاً — الأرقام الدقيقة في المعاينة.</p>
      ) : null}
    </div>
  );
}

function StepParticipants({ f, setF, members, participants, tried }: { f: Form; setF: React.Dispatch<React.SetStateAction<Form>>; members: Member[]; participants: Part[]; tried: boolean }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  const [onlyChanged, setOnlyChanged] = useState(false);
  const pickedSet = new Set(f.picked);
  const base = f.scope === 'custom' ? members : participants.map((p) => p.member);
  const byId = new Map(participants.map((p) => [p.member.id, p]));
  let rows = searchMembers(dq, base).results;
  if (onlyChanged) rows = rows.filter((m) => { const p = byId.get(m.id); return p && p.weight !== 1; });
  const setOverride = (m: Member, patch: Partial<Override>) => setF((x) => {
    const cur = x.overrides[m.id] ?? { weight: m.defaultWeight, reason: defaultReason(m) };
    return { ...x, overrides: { ...x.overrides, [m.id]: { ...cur, ...patch } } };
  });
  const togglePick = (id: number, on: boolean) => setF((x) => ({ ...x, picked: on ? [...x.picked, id] : x.picked.filter((y) => y !== id) }));
  const payers = participants.filter((p) => p.weight > 0).length;

  return (
    <div className="stack lg">
      <Segmented label="المشاركون" value={f.scope} onChange={(v) => setF((x) => ({ ...x, scope: v }))} options={[
        { key: 'all', label: 'كل البالغين', hint: `${arDigits(members.length)} فرداً فعّالاً` },
        { key: 'branches', label: 'حسب الفرع', hint: 'فرع أو أكثر' },
        { key: 'custom', label: 'اختيار بالاسم', hint: 'أسرة أو مجموعة محددة' },
      ]} />
      {f.scope === 'branches' ? (
        <div className="row" role="group" aria-label="الفروع">
          {(Object.keys(BRANCHES) as BranchKey[]).map((b) => (
            <label key={b} className="check-card" style={{ flex: '1 1 200px' }}>
              <input type="checkbox" checked={f.branches.includes(b)} onChange={(e) => setF((x) => ({ ...x, branches: e.target.checked ? [...x.branches, b] : x.branches.filter((y) => y !== b) }))} />
              <span><b>{BRANCHES[b].title}</b><span className="cell-sub">{arDigits(members.filter((m) => m.branch === b).length)} فرداً</span></span>
            </label>
          ))}
        </div>
      ) : null}
      <div className="row between">
        <div className="row tight">
          <Pill tone="accent">المشاركون <bdi>{arDigits(participants.length)}</bdi></Pill>
          <Pill tone="ok">الدافعون <bdi>{arDigits(payers)}</bdi></Pill>
          <Pill tone="muted">المعفون <bdi>{arDigits(participants.length - payers)}</bdi></Pill>
        </div>
        <div className="row tight">
          {f.scope === 'custom' ? <>
            <button className="btn sm ghost" onClick={() => setF((x) => ({ ...x, picked: [...new Set([...x.picked, ...rows.map((m) => m.id)])] }))}>تحديد المعروضين</button>
            <button className="btn sm ghost" onClick={() => setF((x) => ({ ...x, picked: [] }))}>إلغاء التحديد</button>
          </> : null}
          <label className="check small"><input type="checkbox" checked={onlyChanged} onChange={(e) => setOnlyChanged(e.target.checked)} />غير الحصة الكاملة فقط</label>
        </div>
      </div>
      {tried && !participants.length ? <p className="note bad"><Icon name="alert" size={18} />اختر مشاركاً واحداً على الأقل.</p> : null}
      <label className="search" style={{ maxWidth: 'none' }}>
        <Icon name="search" size={18} />
        <span className="sr-only">بحث في المشاركين</span>
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث لتعديل وزن فرد أو إعفائه…" />
      </label>
      <p className="small dim">الوزن: ١ حصة كاملة، ٠٫٥ نصف حصة (طالب مثلاً)، ٢ حصتان، ٠ معفى. القيم الافتراضية من بيانات كل فرد.</p>
      <div className="table-wrap" style={{ maxHeight: 480 }}>
        <table>
          <thead><tr>{f.scope === 'custom' ? <th>مشارك</th> : null}<th>رقم</th><th>الاسم</th><th>الفرع</th><th>الوزن</th><th>السبب (للإعفاء أو الوزن)</th></tr></thead>
          <tbody>
            {rows.map((m) => {
              const p = byId.get(m.id);
              const included = f.scope !== 'custom' || pickedSet.has(m.id);
              const w = p?.weight ?? f.overrides[m.id]?.weight ?? m.defaultWeight;
              const reason = p?.reason ?? f.overrides[m.id]?.reason ?? defaultReason(m);
              return (
                <tr key={m.id} className={included ? '' : 'faint'}>
                  {f.scope === 'custom' ? <td><input type="checkbox" className="check" style={{ width: 18, height: 18, accentColor: 'var(--accent)' }} checked={included} onChange={(e) => togglePick(m.id, e.target.checked)} aria-label={`إشراك ${m.fullName}`} /></td> : null}
                  <td className="no"><bdi>{arDigits(m.id)}</bdi></td>
                  <td>{m.fullName}</td>
                  <td className="small dim">{BRANCHES[m.branch].short}</td>
                  <td>
                    <select className="input weight-input" value={w} disabled={!included} aria-label={`وزن ${m.fullName}`}
                      onChange={(e) => { const nw = Number(e.target.value); setOverride(m, { weight: nw, reason: nw === 1 ? '' : reason }); }}>
                      {(WEIGHTS.includes(w) ? WEIGHTS : [...WEIGHTS, w].sort((a, b) => a - b)).map((x) => <option key={x} value={x}>{arDigits(String(x))}</option>)}
                    </select>
                  </td>
                  <td>
                    {w !== 1 ? (
                      <input className="input reason-input" value={reason} disabled={!included} placeholder={w === 0 ? 'سبب الإعفاء' : 'سبب الوزن'} aria-label={`سبب ${m.fullName}`}
                        onChange={(e) => setOverride(m, { weight: w, reason: e.target.value })} aria-invalid={w === 0 && !reason.trim() ? true : undefined} />
                    ) : <span className="faint small">—</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length ? <Empty title="لا أحد هنا">{f.scope === 'branches' ? 'اختر فرعاً واحداً على الأقل.' : 'غيّر البحث.'}</Empty> : null}
      </div>
    </div>
  );
}

function sharesSummary(alloc: Allocation, participants: Part[]) {
  // تجميع: (الوزن، الحصة) ← عدد
  const groups = new Map<string, { weight: number; amount: number; count: number }>();
  alloc.shares.forEach((s, i) => {
    const w = participants[i]!.weight;
    const k = `${w}|${s.amount}`;
    const g = groups.get(k) ?? { weight: w, amount: s.amount, count: 0 };
    g.count++;
    groups.set(k, g);
  });
  return [...groups.values()].sort((a, b) => b.weight - a.weight || b.amount - a.amount);
}

function StepPreview({ f, amount, preview, warnings, participants }: { f: Form; amount: number | null; preview: { alloc: Allocation | null; error: string | null }; warnings: string[]; participants: Part[] }) {
  const [q, setQ] = useState('');
  const dq = useDebounced(q);
  if (preview.error || !preview.alloc || !amount) {
    return <div className="note bad" role="alert"><Icon name="alert" size={18} />{preview.error ?? 'أكمل الخطوات السابقة.'}</div>;
  }
  const a = preview.alloc;
  const full = a.shares.filter((_, i) => participants[i]!.weight === 1).map((s) => s.amount);
  const lo = full.length ? Math.min(...full) : 0;
  const hi = full.length ? Math.max(...full) : 0;
  const groups = sharesSummary(a, participants);
  const shown = new Set(searchMembers(dq, participants.map((p) => p.member)).results.map((m) => m.id));
  return (
    <div className="stack lg">
      <div className="preview-hero" aria-live="polite">
        <div className="main-figure"><span>حصة الفرد (الحصة الكاملة)</span><b>{full.length ? (lo === hi ? <Money n={lo} /> : <><Money n={lo} /> – <Money n={hi} /></>) : '—'}</b></div>
        <div><span>المجموع</span><b><Money n={a.total} /></b></div>
        <div><span>الفائض للصندوق</span><b><Money n={a.surplus} /></b></div>
        <div><span>الدافعون</span><b><bdi>{arDigits(a.payers)}</bdi></b></div>
        <div><span>المعفون</span><b><bdi>{arDigits(participants.length - a.payers)}</bdi></b></div>
      </div>
      {f.mode === 'total' ? <p className="small dim">المطلوب <Money n={amount} />{f.method === 'exact' ? ' يُقسم بالضبط (طريقة أكبر الباقي: الفرق فئة واحدة على الأكثر).' : ' — كل حصة مقرّبة للأعلى.'}</p> : null}
      {warnings.length ? <div className="stack" style={{ gap: 6 }}>{warnings.map((w) => <div key={w} className="note warn"><Icon name="alert" size={18} />{w}</div>)}</div> : null}
      <div>
        <h3 style={{ marginBottom: 8 }}>توزيع الحصص</h3>
        <div className="table-wrap">
          <table>
            <thead><tr><th>الوزن</th><th className="n">الحصة</th><th className="n">العدد</th><th className="n">المجموع</th></tr></thead>
            <tbody>
              {groups.map((g) => (
                <tr key={`${g.weight}|${g.amount}`}>
                  <td>{weightText(g.weight)}</td>
                  <td className="n"><Money n={g.amount} /></td>
                  <td className="n"><bdi className="num">{arDigits(g.count)}</bdi></td>
                  <td className="n"><Money n={g.amount * g.count} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td>المجموع</td><td /><td className="n"><bdi className="num">{arDigits(participants.length)}</bdi></td><td className="n"><Money n={a.total} /></td></tr></tfoot>
          </table>
        </div>
      </div>
      <div className="stack">
        <div className="row between">
          <h3>حصة كل فرد</h3>
          <label className="search" style={{ maxWidth: 320 }}><Icon name="search" size={18} /><span className="sr-only">بحث</span><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ابحث…" /></label>
        </div>
        <div className="table-wrap" style={{ maxHeight: 420 }}>
          <table>
            <thead><tr><th>رقم</th><th>الاسم</th><th>الوزن</th><th className="n">الحصة</th></tr></thead>
            <tbody>
              {a.shares.map((s, i) => {
                const p = participants[i]!;
                if (!shown.has(p.member.id)) return null;
                return (
                  <tr key={s.id}>
                    <td className="no"><bdi>{arDigits(s.id)}</bdi></td>
                    <td>{p.member.fullName}{p.reason ? <span className="cell-sub">{p.reason}</span> : null}</td>
                    <td className="small">{arDigits(String(p.weight))}</td>
                    <td className="n">{s.amount ? <Money n={s.amount} /> : <span className="chip exempt">معفى</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function StepReview({ f, amount, preview, warnings, participants, onEdit }: { f: Form; amount: number | null; preview: { alloc: Allocation | null; error: string | null }; warnings: string[]; participants: Part[]; onEdit: (i: number) => void }) {
  if (preview.error || !preview.alloc || !amount) return <div className="note bad" role="alert"><Icon name="alert" size={18} />{preview.error ?? 'أكمل الخطوات السابقة.'}</div>;
  const a = preview.alloc;
  const scopeText = f.scope === 'all' ? 'كل البالغين الفعّالين' : f.scope === 'branches' ? f.branches.map((b) => BRANCHES[b].title).join('، ') : 'اختيار بالاسم';
  const Edit = ({ i }: { i: number }) => <button className="btn sm ghost" onClick={() => onEdit(i)}><Icon name="edit" size={15} />تعديل</button>;
  return (
    <div className="stack lg">
      <dl className="kv">
        <dt>العنوان</dt><dd className="row between">{f.title}{f.confidential ? <Pill tone="gold">سرية</Pill> : null}<Edit i={0} /></dd>
        {f.body ? <><dt>النص</dt><dd className="body-text" style={{ fontSize: 15 }}>{f.body}</dd></> : null}
        <dt>لمن</dt><dd>{f.beneficiary || '—'}</dd>
        <dt>آخر موعد</dt><dd>{f.deadline ? fmtDate(fromDateInput(f.deadline)) : 'بلا موعد'}</dd>
        <dt>المبلغ</dt><dd className="row between">{modeText({ mode: f.mode, method: f.method, amount, step: f.step })}<Edit i={1} /></dd>
        <dt>المشاركون</dt><dd className="row between">{scopeText} — <bdi>{arDigits(participants.length)}</bdi> فرداً، منهم <bdi>{arDigits(participants.length - a.payers)}</bdi> معفى<Edit i={2} /></dd>
      </dl>
      <div className="preview-hero">
        <div><span>الدافعون</span><b><bdi>{arDigits(a.payers)}</bdi></b></div>
        <div className="main-figure"><span>المجموع المستحق</span><b><Money n={a.total} /></b></div>
        <div><span>الفائض للصندوق</span><b><Money n={a.surplus} /></b></div>
      </div>
      {warnings.map((w) => <div key={w} className="note warn"><Icon name="alert" size={18} />{w}</div>)}
      <p className="note info"><Icon name="alert" size={18} />بعد النشر يصل لكل فرد إشعار بمبلغه هو، ولا يمكن تغيير المبالغ (تُلغى المناسبة وتُنشأ غيرها إن لزم). النص والموعد يمكن تعديلهما.</p>
    </div>
  );
}
