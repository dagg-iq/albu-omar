import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { fmtDate } from '../lib/format';

/**
 * الطباعة: المحتوى يُرسم في عنصر خاص خارج اللوحة، وورقة الطباعة (@media print) تُخفي كل شيء غيره.
 * printDoc(<Receipt …/>) ← نافذة الطباعة في المتصفح (ومنها «حفظ PDF»).
 */
let setDoc: ((d: { node: ReactNode; title: string } | null) => void) | null = null;

export function printDoc(node: ReactNode, title = 'البو عمر') {
  setDoc?.({ node, title });
}

export function PrintHost() {
  const [doc, set] = useState<{ node: ReactNode; title: string } | null>(null);
  useEffect(() => {
    setDoc = set;
    const after = () => set(null);
    window.addEventListener('afterprint', after);
    return () => { setDoc = null; window.removeEventListener('afterprint', after); };
  }, []);
  useEffect(() => {
    if (!doc) return;
    const old = document.title;
    document.title = doc.title; // اسم ملف PDF المقترح
    // ننتظر رسم المحتوى والخطوط قبل فتح نافذة الطباعة
    const t = setTimeout(() => {
      void document.fonts.ready.then(() => window.print());
    }, 60);
    const restore = () => { document.title = old; };
    window.addEventListener('afterprint', restore, { once: true });
    return () => clearTimeout(t);
  }, [doc]);
  if (!doc) return null;
  return createPortal(<div className="print-root" data-print-root>{doc.node}</div>, document.body);
}

/** رأس ورقة مطبوعة: الشعار والعنوان والتاريخ */
export function PaperHead({ title, sub }: { title: string; sub?: ReactNode }) {
  return (
    <div className="paper-head">
      <img src={`${import.meta.env.BASE_URL}logo-mark.svg`} alt="" width={54} height={54} />
      <div className="paper-head-text">
        <div className="paper-org">عشيرة البو عمر</div>
        <h1>{title}</h1>
        {sub ? <div className="paper-sub">{sub}</div> : null}
      </div>
      <div className="paper-date">
        <span>التاريخ</span>
        <b>{fmtDate(new Date().toISOString())}</b>
      </div>
    </div>
  );
}
