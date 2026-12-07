import { arDigits, BRANCHES, type Member } from '@albuomar/shared';
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { searchMembers } from '../lib/ledger';
import { Icon } from './icons';

/**
 * اختيار فرد بالبحث (combobox): اكتب جزءاً من الاسم أو رقم القائمة ← الأسهم ← Enter.
 * البحث بالتوحيد العربي، ومع خطأ إملائي يقترح أقرب الأسماء.
 */
export function MemberPicker({
  members, value, onChange, placeholder = 'ابحث بالاسم أو الرقم…', label = 'الفرد', describe, autoFocus, invalid,
}: {
  members: readonly Member[];
  value: number | null;
  onChange: (id: number | null) => void;
  placeholder?: string;
  label?: string;
  describe?: (m: Member) => ReactNode;
  autoFocus?: boolean;
  invalid?: boolean;
}) {
  const selected = value !== null ? members.find((m) => m.id === value) ?? null : null;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  const { results, fuzzy } = useMemo(() => searchMembers(q, members), [q, members]);
  const shown = results.slice(0, 40);

  useEffect(() => setActive(0), [q]);
  useEffect(() => {
    const onDoc = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const pick = (m: Member) => {
    onChange(m.id);
    setQ('');
    setOpen(false);
  };
  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setOpen(true); setActive((a) => Math.min(a + 1, shown.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') {
      if (open && shown[active]) { e.preventDefault(); pick(shown[active]!); }
    } else if (e.key === 'Escape' && open) { e.preventDefault(); e.stopPropagation(); setOpen(false); }
  };
  useEffect(() => {
    if (!open) return;
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open, listId]);

  if (selected) {
    return (
      <div className="picked">
        <span className="picked-no"><bdi>{arDigits(selected.id)}</bdi></span>
        <div className="picked-text">
          <b>{selected.fullName}</b>
          <span className="small dim">{BRANCHES[selected.branch].title}{describe ? <> · {describe(selected)}</> : null}</span>
        </div>
        <button type="button" className="btn sm ghost" onClick={() => { onChange(null); setTimeout(() => input.current?.focus(), 0); }} aria-label={`تغيير ${label}`}>تغيير</button>
      </div>
    );
  }

  return (
    <div className="combo" ref={box}>
      <div className={`combo-input${invalid ? ' invalid' : ''}`}>
        <Icon name="search" size={18} />
        <input
          ref={input}
          className="input bare"
          role="combobox"
          aria-label={label}
          aria-expanded={open}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={open && shown[active] ? `${listId}-${active}` : undefined}
          autoFocus={autoFocus}
          data-autofocus={autoFocus ? true : undefined}
          value={q}
          placeholder={placeholder}
          onChange={(e) => { setQ(e.target.value); setOpen(true); }}
          onClick={() => setOpen(true)}
          onKeyDown={onKey}
          autoComplete="off"
        />
      </div>
      {open ? (
        <ul className="combo-list" role="listbox" id={listId} aria-label={label}>
          {fuzzy ? <li className="combo-note" role="presentation">لا تطابق تام — أقرب الأسماء:</li> : null}
          {shown.map((m, i) => (
            <li key={m.id} id={`${listId}-${i}`} role="option" aria-selected={i === active} className={i === active ? 'on' : ''}
              onMouseDown={(e) => { e.preventDefault(); pick(m); }} onMouseEnter={() => setActive(i)}>
              <span className="combo-no"><bdi>{arDigits(m.id)}</bdi></span>
              <span className="combo-name">{m.fullName}</span>
              <span className="combo-meta">{describe ? describe(m) : BRANCHES[m.branch].short}</span>
            </li>
          ))}
          {!shown.length ? <li className="combo-note" role="presentation">لا نتائج</li> : null}
          {results.length > shown.length ? <li className="combo-note" role="presentation">اكتب أكثر لتضييق النتائج ({arDigits(results.length)})</li> : null}
        </ul>
      ) : null}
    </div>
  );
}
