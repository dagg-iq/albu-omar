import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useFocusTrap } from './ui';

/**
 * نوافذ التأكيد والإدخال بتصميم اللوحة بدل نوافذ المتصفح.
 * askConfirm(...) و askText(...) تعيدان Promise (استعملهما مع await).
 */
interface ConfirmReq { kind: 'confirm'; title: string; detail?: ReactNode; ok: string; danger: boolean; resolve: (v: boolean) => void }
interface TextReq {
  kind: 'text'; title: string; detail?: ReactNode; label: string; value: string; placeholder?: string; required: boolean; multiline: boolean; ok: string; danger: boolean;
  resolve: (v: string | null) => void;
}
type Req = (ConfirmReq | TextReq) & { id?: number };
let seq = 0;

let setReq: ((r: Req | null) => void) | null = null;
const queue: Req[] = [];
function push(r: Req) {
  r.id = ++seq;
  if (setReq) setReq(r); else queue.push(r);
}

export const askConfirm = (title: string, opts: { detail?: ReactNode; ok?: string; danger?: boolean } = {}) =>
  new Promise<boolean>((resolve) => push({ kind: 'confirm', title, detail: opts.detail, ok: opts.ok ?? 'نعم', danger: opts.danger ?? false, resolve }));

export const askText = (
  title: string,
  opts: { detail?: ReactNode; label?: string; value?: string; placeholder?: string; required?: boolean; multiline?: boolean; ok?: string; danger?: boolean } = {},
) =>
  new Promise<string | null>((resolve) => push({
    kind: 'text', title, detail: opts.detail, label: opts.label ?? '', value: opts.value ?? '', placeholder: opts.placeholder, required: opts.required ?? false,
    multiline: opts.multiline ?? false, ok: opts.ok ?? 'موافق', danger: opts.danger ?? false, resolve,
  }));

export function DialogHost() {
  const [req, set] = useState<Req | null>(null);
  useEffect(() => {
    setReq = (r) => set(r);
    const next = queue.shift();
    if (next) set(next);
    return () => { setReq = null; };
  }, []);
  if (!req) return null;
  const done = () => {
    set(null);
    const next = queue.shift();
    if (next) setTimeout(() => setReq?.(next), 0);
  };
  return <DialogView key={req.id} req={req} done={done} />;
}

function DialogView({ req, done }: { req: Req; done: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [text, setText] = useState(req.kind === 'text' ? req.value : '');
  const [err, setErr] = useState<string | null>(null);
  const cancel = () => {
    if (req.kind === 'confirm') req.resolve(false); else req.resolve(null);
    done();
  };
  const ok = () => {
    if (req.kind === 'confirm') req.resolve(true);
    else {
      if (req.required && !text.trim()) { setErr('هذا الحقل مطلوب'); return; }
      req.resolve(text.trim());
    }
    done();
  };
  useFocusTrap(ref, cancel);
  return (
    <div className="dlg-back" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) cancel(); }}>
      <div ref={ref} data-layer className="dlg" role="alertdialog" aria-modal="true" aria-labelledby="dlg-title" tabIndex={-1}>
        <h3 id="dlg-title">{req.title}</h3>
        {req.detail ? <div className="dlg-detail">{req.detail}</div> : null}
        {req.kind === 'text' ? (
          <label className="field">
            {req.label ? <span className="field-label">{req.label}</span> : null}
            {req.multiline
              ? <textarea data-autofocus className="input" rows={3} value={text} placeholder={req.placeholder} onChange={(e) => { setText(e.target.value); setErr(null); }} />
              : <input data-autofocus className="input" value={text} placeholder={req.placeholder} onChange={(e) => { setText(e.target.value); setErr(null); }}
                  onKeyDown={(e) => { if (e.key === 'Enter') ok(); }} />}
            {err ? <span className="field-error" role="alert">{err}</span> : null}
          </label>
        ) : null}
        <div className="dlg-actions">
          <button type="button" className={`btn ${req.danger ? 'danger' : 'primary'}`} data-autofocus={req.kind === 'confirm' ? true : undefined} onClick={ok}>{req.ok}</button>
          <button type="button" className="btn" onClick={cancel}>إلغاء</button>
        </div>
      </div>
    </div>
  );
}
