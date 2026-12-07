import { formatIQD, normalizePhone, ROUNDING_STEPS, type AppSettings } from '@albuomar/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { askConfirm } from '../components/dialog';
import { Icon } from '../components/icons';
import { Btn, ErrorBox, Loading, PageHead, Segmented, useAction } from '../components/ui';
import { useAuth } from '../lib/auth';
import { backend, isMock, resetDemoData } from '../lib/backend';
import { useQuery } from '../lib/hooks';
import { THEME_TEXT, useTheme, type ThemePref } from '../lib/theme';

function Row({ title, desc, children }: { title: string; desc: ReactNode; children: ReactNode }) {
  return (
    <div className="settings-row">
      <div><h3>{title}</h3><p>{desc}</p></div>
      <div>{children}</div>
    </div>
  );
}

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <label className="switch">
      <input type="checkbox" role="switch" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
      <span className="track" />
      <span>{checked ? 'مفعّل' : 'متوقف'}</span>
    </label>
  );
}

export default function Settings() {
  const { isAdmin } = useAuth();
  const q = useQuery(() => backend.settings(), [], ['settings']);
  const [s, setS] = useState<AppSettings | null>(null);
  const [theme, setTheme] = useTheme();
  const { busy, run } = useAction();
  useEffect(() => { if (q.data) setS(q.data); }, [q.data]);

  if (q.error) return <><PageHead title="الإعدادات" /><ErrorBox error={q.error} onRetry={() => void q.reload()} /></>;
  if (!q.data || !s) return <><PageHead title="الإعدادات" /><Loading /></>;
  const set = <K extends keyof AppSettings>(k: K, v: AppSettings[K]) => setS((x) => (x ? { ...x, [k]: v } : x));
  const dirty = JSON.stringify(s) !== JSON.stringify(q.data);
  const phoneBad = !!s.contactPhone && !normalizePhone(s.contactPhone);
  const save = () => run(() => backend.updateSettings({ ...s, contactPhone: s.contactPhone ? normalizePhone(s.contactPhone) ?? s.contactPhone : '' }), 'حُفظت الإعدادات');
  const ro = !isAdmin;

  return (
    <>
      <PageHead title="الإعدادات" sub={ro ? 'تعديل الإعدادات للشيخ والمدير فقط — تراها هنا للاطلاع.' : 'تُطبَّق على التطبيق واللوحة فور الحفظ.'}>
        {isAdmin ? <>
          <Btn onClick={() => setS(q.data!)} disabled={!dirty || busy}>تراجع</Btn>
          <Btn className="primary" icon="check" busy={busy} disabled={!dirty || phoneBad} onClick={save}>حفظ الإعدادات</Btn>
        </> : null}
      </PageHead>

      <section className="card">
        <h2>المال</h2>
        <Row title="فئة التقريب الافتراضية" desc="تُقرَّب حصص المناسبات الجديدة للأعلى لأقرب هذه الفئة (أصغر فئة متداولة في العراق ٢٥٠). يمكن تغييرها لكل مناسبة.">
          <select className="input" value={s.defaultStep} disabled={ro} onChange={(e) => set('defaultStep', Number(e.target.value))} aria-label="فئة التقريب">
            {ROUNDING_STEPS.map((x) => <option key={x} value={x}>لأقرب {formatIQD(x)}</option>)}
          </select>
        </Row>
        <Row title="التذكير التلقائي" desc="يصل لمن لم يدفع تذكير كل كذا يوماً قبل آخر موعد المناسبة. صفر = لا تذكير.">
          <span className="row tight">
            <input className="input" type="number" min={0} max={60} style={{ width: 100 }} value={s.reminderEveryDays} disabled={ro} aria-label="أيام التذكير"
              onChange={(e) => set('reminderEveryDays', Math.max(0, Math.min(60, Math.floor(Number(e.target.value) || 0))))} />
            <span className="dim">{s.reminderEveryDays ? 'يوماً' : 'بلا تذكير'}</span>
          </span>
        </Row>
        <Row title="الشفافية: نسبة الجمع" desc="يرى كل فرد نسبة ما جُمع لكل مناسبة (أرقاماً فقط — لا يرى أسماء من دفع ومن لم يدفع أبداً).">
          <Switch label="إظهار نسبة الجمع" checked={s.showCollectedPercent} disabled={ro} onChange={(v) => set('showCollectedPercent', v)} />
        </Row>
      </section>

      <section className="card">
        <h2>التسجيل والهوية</h2>
        <Row title="القبول التلقائي للمطابق تماماً" desc="من تطابق هويته واسمه المكتوب اسماً في القائمة تماماً (وغير مستعمل) يُقبل فوراً. غيره يُراجع في «طلبات التسجيل».">
          <Switch label="القبول التلقائي" checked={s.autoApproveExact} disabled={ro} onChange={(v) => set('autoApproveExact', v)} />
        </Row>
        <Row title="حذف صور الهويات" desc="تُحذف صورة البطاقة بعد اعتماد الحساب بكذا يوماً (تبقى صورة الوجه). صفر = لا تُحذف. الرقم الوطني لا يُحفظ أبداً.">
          <span className="row tight">
            <input className="input" type="number" min={0} max={3650} style={{ width: 100 }} value={s.idRetentionDays} disabled={ro} aria-label="أيام حفظ الهوية"
              onChange={(e) => set('idRetentionDays', Math.max(0, Math.floor(Number(e.target.value) || 0)))} />
            <span className="dim">{s.idRetentionDays ? 'يوماً' : 'لا تُحذف'}</span>
          </span>
        </Row>
        <Row title="هاتف التواصل" desc="يظهر في التطبيق لمن ينتظر الموافقة أو نسي رمزه.">
          <input className="input" type="tel" dir="ltr" style={{ textAlign: 'right' }} value={s.contactPhone} disabled={ro} onChange={(e) => set('contactPhone', e.target.value)}
            aria-invalid={phoneBad} aria-label="هاتف التواصل" />
          {phoneBad ? <span className="field-error">رقم غير صحيح</span> : null}
        </Row>
      </section>

      <section className="card">
        <h2>هذا الجهاز</h2>
        <Row title="المظهر" desc="فاتح أو غامق، أو تلقائي حسب إعداد الجهاز.">
          <Segmented label="المظهر" value={theme} onChange={setTheme} options={(['system', 'light', 'dark'] as ThemePref[]).map((k) => ({ key: k, label: THEME_TEXT[k].split(' ')[0]! }))} />
        </Row>
        {isMock ? (
          <Row title="البيانات التجريبية" desc="تعمل اللوحة الآن على بيانات تجريبية محفوظة في هذا المتصفح (لا قاعدة بيانات بعد). إعادتها تمسح كل ما سجّلته هنا وتعيد البيانات الأصلية.">
            <Btn className="danger" icon="undo" onClick={async () => {
              if (await askConfirm('إعادة البيانات التجريبية؟', { detail: 'يُمسح كل ما أضفته (مناسبات، دفعات، تعديلات) وتعود البيانات الأصلية، ويلزم الدخول من جديد.', ok: 'إعادة البيانات', danger: true })) resetDemoData();
            }}>إعادة البيانات التجريبية</Btn>
          </Row>
        ) : null}
      </section>
      <p className="small dim"><Icon name="alert" size={15} /> مصدر البيانات: {isMock ? 'تجريبي (في المتصفح)' : 'Supabase'}.</p>
    </>
  );
}
