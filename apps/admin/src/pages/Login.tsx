import { DEMO_ACCOUNTS, DEMO_PIN, isStaff, normalizePhone, ROLE_TEXT } from '@albuomar/shared';
import { useState } from 'react';
import { Icon } from '../components/icons';
import { Btn, Field, Logo } from '../components/ui';
import { useAuth } from '../lib/auth';
import { isMock } from '../lib/backend';
import { errorText } from '../lib/hooks';

export default function Login() {
  const { signIn, denied } = useAuth();
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (p = phone, c = pin) => {
    setError(null);
    if (!normalizePhone(p)) { setError('اكتب رقم هاتف عراقي صحيحاً (مثل 07701234567)'); return; }
    if (!/^\d{6}$/.test(c)) { setError('الرمز السري ٦ أرقام'); return; }
    setBusy(true);
    try {
      await signIn(p, c);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="login">
      <form className="card login-card" onSubmit={(e) => { e.preventDefault(); void submit(); }} noValidate>
        <div className="login-brand">
          <Logo size={64} />
          <div>
            <h1>البو عمر</h1>
            <span>لوحة التحكم — للشيخ والمسؤولين</span>
          </div>
        </div>

        {denied ? (
          <div className="note warn" role="alert">
            <Icon name="alert" size={18} />
            <span>
              أهلاً بك. هذه اللوحة للمسؤولين (الشيخ، المدير، أمين الصندوق) فقط، وحسابك «{ROLE_TEXT[denied]}».
              {denied === 'collector' ? ' سجّل دفعات أسرتك من تطبيق الهاتف.' : ' تجد ما عليك وكل التفاصيل في تطبيق الهاتف.'}
            </span>
          </div>
        ) : null}

        <Field label="رقم الهاتف">
          <input className="input" type="tel" inputMode="tel" autoComplete="username" dir="ltr" style={{ textAlign: 'right' }} placeholder="07XX XXX XXXX"
            value={phone} onChange={(e) => setPhone(e.target.value)} autoFocus />
        </Field>
        <Field label="الرمز السري (٦ أرقام)">
          <input className="input pin-input" type="password" inputMode="numeric" autoComplete="current-password" maxLength={6}
            value={pin} onChange={(e) => setPin(e.target.value.replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660)).replace(/\D/g, ''))} />
        </Field>
        {error ? <div className="note bad" role="alert"><Icon name="alert" size={18} />{error}</div> : null}
        <Btn type="submit" className="primary lg" busy={busy}>دخول</Btn>
        <p className="small dim">نسيت الرمز؟ يعيد تعيينه الشيخ أو المدير من صفحة المستخدمين.</p>

        {isMock ? (
          <div className="demo">
            <span className="small dim">نسخة تجريبية — دخول سريع (الرمز {DEMO_PIN}):</span>
            <div className="demo-chips">
              {DEMO_ACCOUNTS.map((a) => (
                <button key={a.phone} type="button" disabled={busy} onClick={() => { setPhone(a.phone); setPin(DEMO_PIN); void submit(a.phone, DEMO_PIN); }}
                  title={isStaff(a.role) ? 'يدخل اللوحة' : 'ليس للمسؤولين — لتجربة رسالة الرفض'}>
                  {a.label}
                </button>
              ))}
            </div>
          </div>
        ) : null}
      </form>
    </div>
  );
}
