import { palette, statusColors } from '@albuomar/shared';
import { useEffect, useState } from 'react';

/**
 * ألوان الهوية من packages/shared/theme.ts تصير متغيرات CSS (مصدر واحد للألوان في التطبيق واللوحة):
 * palette.light.ink2 ← --ink2، heroInk2 ← --hero-ink2، statusColors.paid ← --paid و --paid-bg.
 */
const kebab = (k: string) => k.replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
function block(p: Record<string, string>, s: Record<string, { bg: string; ink: string }>) {
  return [
    ...Object.entries(p).map(([k, v]) => `--${kebab(k)}:${v};`),
    ...Object.entries(s).map(([k, v]) => `--${k}:${v.ink};--${k}-bg:${v.bg};`),
  ].join('');
}

export function installPalette() {
  if (document.getElementById('palette')) return;
  const style = document.createElement('style');
  style.id = 'palette';
  style.textContent =
    `:root{${block(palette.light, statusColors.light)}color-scheme:light}` +
    `:root[data-theme=dark]{${block(palette.dark, statusColors.dark)}color-scheme:dark}`;
  document.head.prepend(style);
}

export type ThemePref = 'system' | 'light' | 'dark';
const KEY = 'albuomar-admin-theme';
const media = () => window.matchMedia('(prefers-color-scheme: dark)');

function apply(pref: ThemePref) {
  const dark = pref === 'dark' || (pref === 'system' && media().matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}

let current: ThemePref = (localStorage.getItem(KEY) as ThemePref | null) ?? 'system';
const listeners = new Set<(p: ThemePref) => void>();

export function setTheme(pref: ThemePref) {
  current = pref;
  localStorage.setItem(KEY, pref);
  apply(pref);
  listeners.forEach((l) => l(pref));
}

export function initTheme() {
  installPalette();
  apply(current);
  media().addEventListener('change', () => apply(current));
}

export function useTheme(): [ThemePref, (p: ThemePref) => void] {
  const [p, setP] = useState(current);
  useEffect(() => {
    listeners.add(setP);
    return () => void listeners.delete(setP);
  }, []);
  return [p, setTheme];
}

export const THEME_TEXT: Record<ThemePref, string> = { system: 'تلقائي (حسب الجهاز)', light: 'فاتح', dark: 'غامق' };
