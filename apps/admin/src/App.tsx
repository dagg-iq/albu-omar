import { arDigits, ROLE_TEXT } from '@albuomar/shared';
import { useEffect, useState } from 'react';
import { NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { Icon, type IconName } from './components/icons';
import { Avatar, Loading, Logo } from './components/ui';
import { useAuth } from './lib/auth';
import { backend, isMock } from './lib/backend';
import { useQuery } from './lib/hooks';
import { THEME_TEXT, useTheme, type ThemePref } from './lib/theme';
import Audit from './pages/Audit';
import Chat from './pages/Chat';
import EventDetail from './pages/EventDetail';
import Events from './pages/Events';
import EventWizard from './pages/EventWizard';
import Fund from './pages/Fund';
import Login from './pages/Login';
import Members from './pages/Members';
import Overview from './pages/Overview';
import Payments from './pages/Payments';
import Posts from './pages/Posts';
import Reports from './pages/Reports';
import Requests from './pages/Requests';
import Settings from './pages/Settings';
import Users from './pages/Users';

type Group = 'home' | 'money' | 'tribe' | 'talk' | 'system';
const GROUP_TITLES: Record<Group, string> = { home: '', money: 'المال', tribe: 'العشيرة', talk: 'التواصل', system: 'النظام' };

const NAV: { to: string; label: string; icon: IconName; g: Group; end?: boolean; badge?: 'requests' | 'claims' }[] = [
  { to: '/', label: 'نظرة عامة', icon: 'home', g: 'home', end: true },
  { to: '/events', label: 'المناسبات', icon: 'events', g: 'money' },
  { to: '/payments', label: 'الدفعات', icon: 'payments', g: 'money', badge: 'claims' },
  { to: '/fund', label: 'الصندوق', icon: 'fund', g: 'money' },
  { to: '/reports', label: 'التقارير', icon: 'reports', g: 'money' },
  { to: '/members', label: 'الأفراد', icon: 'members', g: 'tribe' },
  { to: '/requests', label: 'طلبات التسجيل', icon: 'requests', g: 'tribe', badge: 'requests' },
  { to: '/users', label: 'المستخدمون', icon: 'users', g: 'tribe' },
  { to: '/posts', label: 'الإعلانات', icon: 'posts', g: 'talk' },
  { to: '/chat', label: 'الدردشة', icon: 'chat', g: 'talk' },
  { to: '/settings', label: 'الإعدادات', icon: 'settings', g: 'system' },
  { to: '/audit', label: 'سجل العمليات', icon: 'audit', g: 'system' },
];

const THEME_ICON: Record<ThemePref, IconName> = { system: 'auto', light: 'sun', dark: 'moon' };

function ThemeSwitch() {
  const [pref, setPref] = useTheme();
  return (
    <div className="theme-switch" role="radiogroup" aria-label="المظهر">
      {(['system', 'light', 'dark'] as ThemePref[]).map((p) => (
        <button key={p} type="button" role="radio" aria-checked={pref === p} className={pref === p ? 'on' : ''} onClick={() => setPref(p)} title={THEME_TEXT[p]} aria-label={THEME_TEXT[p]}>
          <Icon name={THEME_ICON[p]} size={17} />
        </button>
      ))}
    </div>
  );
}

function Shell() {
  const { session, signOut } = useAuth();
  const [menu, setMenu] = useState(false);
  const location = useLocation();
  useEffect(() => setMenu(false), [location.pathname]);
  useEffect(() => { window.scrollTo(0, 0); }, [location.pathname]);

  const badges = useQuery(async () => {
    const [v, c] = await Promise.all([backend.listVerifications(), backend.listClaims('pending')]);
    return { requests: v.filter((x) => x.outcome === 'pending').length, claims: c.length };
  }, [], ['verifications', 'claims']);
  const total = (badges.data?.requests ?? 0) + (badges.data?.claims ?? 0);
  const profile = session!.profile;
  const current = NAV.find((n) => (n.end ? location.pathname === n.to : location.pathname.startsWith(n.to)));

  return (
    <div className="shell">
      <a className="skip" href="#main">تخطَّ إلى المحتوى</a>
      <header className="topbar">
        <div className="row tight"><Logo size={28} /><b className="brand-name">البو عمر</b></div>
        <span className="topbar-title">{current?.label}</span>
        <button className="btn sm" onClick={() => setMenu(true)} aria-expanded={menu} aria-controls="side" aria-label="فتح القائمة">
          <Icon name="menu" size={18} />
          {total ? <span className="count">{arDigits(total)}</span> : null}
        </button>
      </header>
      {menu ? <div className="scrim" onClick={() => setMenu(false)} role="presentation" /> : null}
      <nav id="side" className={`side${menu ? ' open' : ''}`} aria-label="القائمة الرئيسية">
        <div className="brand">
          <Logo size={38} />
          <div>
            <b className="brand-name">البو عمر</b>
            <span className="brand-sub">لوحة التحكم</span>
          </div>
          <button className="icon-btn side-close" onClick={() => setMenu(false)} aria-label="إغلاق القائمة"><Icon name="close" /></button>
        </div>
        {isMock ? <div className="mock-note" title="تعمل اللوحة على بيانات تجريبية محفوظة في هذا المتصفح">بيانات تجريبية</div> : null}
        <div className="nav-list">
          {NAV.map((n, i) => {
            const prev = NAV[i - 1];
            const count = n.badge ? badges.data?.[n.badge] ?? 0 : 0;
            return (
              <div key={n.to}>
                {(!prev || prev.g !== n.g) && GROUP_TITLES[n.g] ? <div className="nav-group">{GROUP_TITLES[n.g]}</div> : null}
                <NavLink to={n.to} end={n.end} className="nav-link">
                  <Icon name={n.icon} size={20} className="nav-ic" />
                  <span>{n.label}</span>
                  {count ? <span className="count" aria-label={`${arDigits(count)} بالانتظار`}>{arDigits(count)}</span> : null}
                </NavLink>
              </div>
            );
          })}
        </div>
        <div className="side-foot">
          <div className="me">
            <Avatar name={profile.displayName} size={36} />
            <div className="me-text">
              <b>{profile.displayName}</b>
              <span className="small dim">{ROLE_TEXT[profile.role]}</span>
            </div>
          </div>
          <div className="row between">
            <ThemeSwitch />
            <button className="btn sm ghost" onClick={() => void signOut()}><Icon name="logout" size={17} />خروج</button>
          </div>
        </div>
      </nav>
      <main className="main" id="main" tabIndex={-1}>
        <Routes>
          <Route path="/" element={<Overview />} />
          <Route path="/events" element={<Events />} />
          <Route path="/events/new" element={<EventWizard />} />
          <Route path="/events/:id/publish" element={<EventWizard />} />
          <Route path="/events/:id" element={<EventDetail />} />
          <Route path="/payments" element={<Payments />} />
          <Route path="/fund" element={<Fund />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/members" element={<Members />} />
          <Route path="/requests" element={<Requests />} />
          <Route path="/users" element={<Users />} />
          <Route path="/posts" element={<Posts />} />
          <Route path="/chat" element={<Chat />} />
          <Route path="/settings" element={<Settings />} />
          <Route path="/audit" element={<Audit />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}

export default function App() {
  const { ready, session } = useAuth();
  if (!ready) return <div className="login"><Loading /></div>;
  if (!session) return <Login />;
  return <Shell />;
}
