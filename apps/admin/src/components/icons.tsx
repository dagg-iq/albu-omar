import type { ReactNode } from 'react';

/** أيقونات خطية ٢٤×٢٤ بسماكة ١٫٨ (قواعد الهوية) */
const P = {
  home: <><path d="M3.5 10.5 12 4l8.5 6.5" /><path d="M5.5 9v10.5h13V9" /><path d="M10 19.5v-5h4v5" /></>,
  events: <><rect x="3.5" y="5" width="17" height="15.5" rx="3" /><path d="M3.5 10h17M8 3v4M16 3v4" /><circle cx="12" cy="15" r="1.6" /></>,
  payments: <><rect x="3" y="6" width="18" height="13" rx="3" /><path d="M3 10.5h18" /><path d="M7 15h4" /></>,
  fund: <><path d="M4 9.5 12 5l8 4.5" /><path d="M5.5 10v8M10 10v8M14 10v8M18.5 10v8" /><path d="M3.5 20h17" /></>,
  reports: <><path d="M6 3h8l5 5v13H6z" /><path d="M14 3v5h5" /><path d="M9 13h7M9 17h7M9 9h2" /></>,
  members: <><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c.6-3.6 3.2-5.5 6.5-5.5s5.9 1.9 6.5 5.5" /><path d="M16 4.7a3.5 3.5 0 0 1 0 6.6" /><path d="M18 14.8c1.9.7 3.1 2.4 3.5 5.2" /></>,
  requests: <><rect x="3" y="5" width="18" height="14" rx="3" /><circle cx="8.5" cy="11" r="2.2" /><path d="M5.5 16c.5-1.6 1.6-2.4 3-2.4s2.5.8 3 2.4" /><path d="M14 10h4M14 13.5h3" /></>,
  users: <><circle cx="12" cy="8" r="3.8" /><path d="M4.5 20.5c.8-4 3.7-6 7.5-6s6.7 2 7.5 6" /><path d="M17.5 3.5 19 5l2.5-2.5" /></>,
  posts: <><path d="M4 9.5v5l3 .5 9 4.5V4.5L7 9z" /><path d="M7 15l1.2 4.5h2.3L10 15.4" /><path d="M19 9.5a3 3 0 0 1 0 5" /></>,
  chat: <><path d="M4 5.5h16v11H9.5L5 20.5v-4H4z" /><path d="M8 10h8M8 13h5" /></>,
  settings: <><path d="M4 7h9M17 7h3M4 17h3M11 17h9" /><circle cx="15" cy="7" r="2.2" /><circle cx="9" cy="17" r="2.2" /></>,
  audit: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.2 2" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  search: <><circle cx="11" cy="11" r="6.5" /><path d="m16 16 4.5 4.5" /></>,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  print: <><path d="M7 9V3.5h10V9" /><rect x="3.5" y="9" width="17" height="8" rx="2.5" /><path d="M7 14h10v6.5H7z" /></>,
  excel: <><path d="M6 3h8l5 5v13H6z" /><path d="M14 3v5h5" /><path d="m9.5 12 4 5M13.5 12l-4 5" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  back: <path d="m9 5 7 7-7 7" />,
  next: <path d="m15 5-7 7 7 7" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  undo: <><path d="M9 14 4 9l5-5" /><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" /></>,
  receipt: <><path d="M6 3h12v18l-3-2-3 2-3-2-3 2z" /><path d="M9 8h6M9 12h6M9 16h3" /></>,
  trash: <><path d="M4.5 7h15" /><path d="M9.5 7V4.5h5V7" /><path d="M6.5 7l1 13h9l1-13" /></>,
  edit: <><path d="M4 20h4L19 9l-4-4L4 16z" /><path d="m13.5 6.5 4 4" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" /></>,
  moon: <path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z" />,
  auto: <><circle cx="12" cy="12" r="8.5" /><path d="M12 3.5v17" /><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor" stroke="none" /></>,
  logout: <><path d="M14 4.5h4.5v15H14" /><path d="M10 8l-4 4 4 4M6 12h9" /></>,
  phone: <path d="M6.5 3.5h3l1.5 4-2 1.5a11 11 0 0 0 6 6l1.5-2 4 1.5v3a2 2 0 0 1-2 2A16 16 0 0 1 4.5 5.5a2 2 0 0 1 2-2z" />,
  key: <><circle cx="8" cy="15" r="4" /><path d="m11 12 8.5-8.5M16 7l2.5 2.5M14 9l2 2" /></>,
  alert: <><path d="M12 4 2.5 20h19z" /><path d="M12 10v4.5" /><circle cx="12" cy="17.2" r=".6" /></>,
  id: <><rect x="2.5" y="5" width="19" height="14" rx="2.5" /><circle cx="8" cy="11" r="2.2" /><path d="M5 16c.5-1.5 1.6-2.3 3-2.3s2.5.8 3 2.3" /><path d="M14 10h4.5M14 13.5h3" /></>,
  user: <><circle cx="12" cy="8.5" r="4" /><path d="M4.5 20.5c.8-4 3.7-6 7.5-6s6.7 2 7.5 6" /></>,
  filter: <path d="M4 5h16l-6 7.5V19l-4-2v-4.5z" />,
  download: <><path d="M12 4v11M7 10.5l5 5 5-5" /><path d="M4.5 19.5h15" /></>,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof P;

export function Icon({ name, size = 20, className }: { name: IconName; size?: number; className?: string }) {
  return (
    <svg className={className} viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {P[name]}
    </svg>
  );
}
