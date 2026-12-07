import { arDigits, formatIQD, STATUS_TEXT, type DueStatus } from '@albuomar/shared';
import { cloneElement, createContext, isValidElement, useCallback, useContext, useEffect, useId, useRef, useState, type ReactElement, type ReactNode } from 'react';
import { errorText } from '../lib/hooks';
import { Icon, type IconName } from './icons';

/** شعار البو عمر: قوسان (العشيرة والأسرة) ونقطة ذهبية */
export function Logo({ size = 32, ink = 'var(--accent)', dot = 'var(--gold-bright)' }: { size?: number; ink?: string; dot?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 120 120" aria-hidden="true" focusable="false">
      <path d="M20 106V66Q20 28 60 12Q100 28 100 66V106" fill="none" stroke={ink} strokeWidth="12" strokeLinecap="round" />
      <path d="M40 106V72Q40 46 60 36Q80 46 80 72V106" fill="none" stroke={ink} strokeWidth="12" strokeLinecap="round" />
      <circle cx="60" cy="86" r="9" fill={dot} />
    </svg>
  );
}

/** مبلغ بالدينار، معزول اتجاهياً (لا ينقلب داخل جملة مختلطة) */
export function Money({ n, className }: { n: number; className?: string }) {
  return <bdi className={`num${className ? ` ${className}` : ''}`}>{formatIQD(n)}</bdi>;
}

/** رقم بأرقام مشرقية معزول اتجاهياً */
export function Num({ n }: { n: number | string }) {
  return <bdi className="num">{arDigits(n)}</bdi>;
}

export function StatusChip({ status }: { status: DueStatus }) {
  return <span className={`chip ${status}`}>{STATUS_TEXT[status]}</span>;
}

export function Pill({ tone, children }: { tone?: 'ok' | 'warn' | 'bad' | 'accent' | 'gold' | 'muted'; children: ReactNode }) {
  return <span className={`pill${tone ? ` ${tone}` : ''}`}>{children}</span>;
}

export function Progress({ value, label }: { value: number; label?: string }) {
  const v = Math.max(0, Math.min(100, value));
  return (
    <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={v} aria-label={label ?? 'نسبة الجمع'}>
      <div style={{ inlineSize: `${v}%` }} />
    </div>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} aria-hidden="true" />;
}

export function Loading({ label = 'جارٍ التحميل…' }: { label?: string }) {
  return <div className="loading" role="status"><Spinner /> {label}</div>;
}

export function ErrorBox({ error, onRetry }: { error: string; onRetry?: () => void }) {
  return (
    <div className="errbox" role="alert">
      <Icon name="alert" />
      <span>{error}</span>
      {onRetry ? <button className="btn sm" onClick={onRetry}>إعادة المحاولة</button> : null}
    </div>
  );
}

export function Empty({ title, children, icon = 'search' }: { title?: string; children?: ReactNode; icon?: IconName }) {
  return (
    <div className="empty">
      <span className="empty-ic"><Icon name={icon} size={26} /></span>
      {title ? <b>{title}</b> : null}
      {children ? <span className="dim">{children}</span> : null}
    </div>
  );
}

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="head">
      <div className="head-text">
        <h1>{title}</h1>
        {sub ? <p className="dim">{sub}</p> : null}
      </div>
      {children ? <div className="row head-actions">{children}</div> : null}
    </header>
  );
}

export function Stat({ label, value, hint, tone, icon }: { label: string; value: ReactNode; hint?: ReactNode; tone?: 'hero' | 'warn'; icon?: IconName }) {
  return (
    <div className={`card stat${tone ? ` ${tone}` : ''}`}>
      <div className="stat-top">
        <span className="stat-label">{label}</span>
        {icon ? <span className="stat-ic"><Icon name={icon} size={18} /></span> : null}
      </div>
      <b className="stat-value">{value}</b>
      {hint ? <span className="stat-hint">{hint}</span> : null}
    </div>
  );
}

/**
 * حقل نموذج: العنوان مربوط بالعنصر (htmlFor) والتلميح/الخطأ بـ aria-describedby،
 * فيبقى الاسم المقروء للعنصر هو العنوان وحده.
 */
export function Field({ label, hint, error, children, wide }: { label: string; hint?: ReactNode; error?: string | null; children: ReactNode; wide?: boolean }) {
  const id = useId();
  const native = isValidElement(children) && typeof children.type === 'string' && ['input', 'select', 'textarea'].includes(children.type);
  const descId = error || hint ? `${id}-d` : undefined;
  const control = native
    ? cloneElement(children as ReactElement<Record<string, unknown>>, {
      id: (children.props as { id?: string }).id ?? id,
      'aria-describedby': descId,
      'aria-invalid': error ? true : (children.props as Record<string, unknown>)['aria-invalid'],
    })
    : children;
  return (
    <div className={`field${wide ? ' wide' : ''}`} role={native ? undefined : 'group'} aria-labelledby={native ? undefined : `${id}-l`}>
      <label className="field-label" id={`${id}-l`} htmlFor={native ? ((children as ReactElement<{ id?: string }>).props.id ?? id) : undefined}>{label}</label>
      {control}
      {error ? <span className="field-error" id={descId} role="alert">{error}</span> : hint ? <span className="field-hint" id={descId}>{hint}</span> : null}
    </div>
  );
}

export function Tabs<K extends string>({ options, value, onChange, label }: { options: { key: K; label: string; count?: number }[]; value: K; onChange: (k: K) => void; label?: string }) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const onKey = (e: React.KeyboardEvent, i: number) => {
    // RTL: السهم الأيسر = التالي
    const d = e.key === 'ArrowLeft' ? 1 : e.key === 'ArrowRight' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const j = (i + d + options.length) % options.length;
    refs.current[j]?.focus();
    onChange(options[j]!.key);
  };
  return (
    <div className="tabs" role="tablist" aria-label={label}>
      {options.map((o, i) => (
        <button key={o.key} ref={(el) => { refs.current[i] = el; }} role="tab" type="button" aria-selected={o.key === value} tabIndex={o.key === value ? 0 : -1}
          className={o.key === value ? 'on' : ''} onClick={() => onChange(o.key)} onKeyDown={(e) => onKey(e, i)}>
          {o.label}
          {o.count ? <span className="tab-count">{arDigits(o.count)}</span> : null}
        </button>
      ))}
    </div>
  );
}

/** حقل اختيار بأزرار (بديل الراديو) */
export function Segmented<K extends string>({ options, value, onChange, label }: { options: { key: K; label: string; hint?: string }[]; value: K; onChange: (k: K) => void; label: string }) {
  const name = useId();
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <label key={o.key} className={`seg-opt${o.key === value ? ' on' : ''}`}>
          <input type="radio" name={name} checked={o.key === value} onChange={() => onChange(o.key)} />
          <b>{o.label}</b>
          {o.hint ? <span className="small dim">{o.hint}</span> : null}
        </label>
      ))}
    </div>
  );
}

// ───────────────────────────────────────────── نوافذ

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** يحبس التنقل بـ Tab داخل النافذة، ويعيد التركيز لما قبلها عند الإغلاق */
export function useFocusTrap(ref: React.RefObject<HTMLElement | null>, onEscape?: () => void) {
  const esc = useRef(onEscape);
  esc.current = onEscape;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const el = ref.current;
    if (!el) return;
    const first = el.querySelector<HTMLElement>('[autofocus], [data-autofocus]') ?? el.querySelector<HTMLElement>(FOCUSABLE);
    setTimeout(() => (first ?? el).focus(), 0);
    const onKey = (e: KeyboardEvent) => {
      // النافذة العليا فقط تستجيب
      const layers = document.querySelectorAll('[data-layer]');
      if (layers[layers.length - 1] !== el) return;
      if (e.key === 'Escape' && esc.current) {
        e.stopPropagation();
        esc.current();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(el.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((x) => x.offsetParent !== null);
      if (!items.length) return;
      const a = items[0]!;
      const z = items[items.length - 1]!;
      if (e.shiftKey && document.activeElement === a) { e.preventDefault(); z.focus(); }
      else if (!e.shiftKey && document.activeElement === z) { e.preventDefault(); a.focus(); }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (prev && document.contains(prev)) prev.focus();
    };
  }, [ref]);
}

export function Modal({ title, onClose, children, footer, size = 'md' }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; size?: 'sm' | 'md' | 'lg' }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  const titleId = useId();
  return (
    <div className="modal-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} role="presentation">
      <div ref={ref} data-layer className={`modal ${size}`} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="modal-head">
          <h2 id={titleId}>{title}</h2>
          <button className="icon-btn" onClick={onClose} aria-label="إغلاق" type="button"><Icon name="close" /></button>
        </div>
        <div className="modal-body">{children}</div>
        {footer ? <div className="modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

/** لوحة جانبية (تنزلق من اليسار في الواجهة العربية) */
export function Drawer({ title, sub, onClose, children, footer }: { title: string; sub?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useFocusTrap(ref, onClose);
  const titleId = useId();
  return (
    <div className="drawer-bg" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }} role="presentation">
      <aside ref={ref} data-layer className="drawer" role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="drawer-head">
          <div style={{ minWidth: 0 }}>
            <h2 id={titleId}>{title}</h2>
            {sub ? <div className="small dim">{sub}</div> : null}
          </div>
          <button className="icon-btn" onClick={onClose} aria-label="إغلاق" type="button"><Icon name="close" /></button>
        </div>
        <div className="drawer-body">{children}</div>
        {footer ? <div className="drawer-foot">{footer}</div> : null}
      </aside>
    </div>
  );
}

// ───────────────────────────────────────────── تنبيهات وعمليات

interface ToastItem { id: number; msg: string; err: boolean }
const ToastCtx = createContext<(msg: string, err?: boolean) => void>(() => {});

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);
  const show = useCallback((msg: string, err = false) => {
    const id = ++seq.current;
    setItems((x) => [...x.slice(-2), { id, msg, err }]);
    setTimeout(() => setItems((x) => x.filter((t) => t.id !== id)), err ? 6000 : 3000);
  }, []);
  return (
    <ToastCtx.Provider value={show}>
      {children}
      <div className="toasts" role="status" aria-live="polite">
        {items.map((t) => (
          <div key={t.id} className={`toast${t.err ? ' err' : ''}`}>
            <Icon name={t.err ? 'alert' : 'check'} size={18} />
            <span>{t.msg}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}
export const useToast = () => useContext(ToastCtx);

/** ينفّذ عملية: حالة انشغال + رسالة نجاح أو خطأ عربي */
export function useAction() {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const run = useCallback(async <T,>(fn: () => Promise<T>, success?: string): Promise<T | undefined> => {
    setBusy(true);
    try {
      const r = await fn();
      if (success) toast(success);
      return r;
    } catch (e) {
      toast(errorText(e), true);
      return undefined;
    } finally {
      setBusy(false);
    }
  }, [toast]);
  return { busy, run };
}

/** زر يعرض دائرة انتظار أثناء العملية */
export function Btn({ busy, children, className = '', icon, ...rest }: React.ButtonHTMLAttributes<HTMLButtonElement> & { busy?: boolean; icon?: IconName }) {
  return (
    <button type="button" {...rest} className={`btn ${className}`} disabled={rest.disabled || busy} aria-busy={busy || undefined}>
      {busy ? <Spinner size={16} /> : icon ? <Icon name={icon} size={18} /> : null}
      {children}
    </button>
  );
}

/** صورة رمزية: الحرف الأول من الاسم */
export function Avatar({ name, url, size = 36 }: { name: string; url?: string | null; size?: number }) {
  return url
    ? <img className="avatar" src={url} alt="" style={{ width: size, height: size }} />
    : <span className="avatar" style={{ width: size, height: size, fontSize: size * 0.42 }} aria-hidden="true">{name.trim().charAt(0) || '؟'}</span>;
}
