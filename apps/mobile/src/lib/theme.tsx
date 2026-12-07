import AsyncStorage from '@react-native-async-storage/async-storage';
import { palette, statusColors, type ThemeColors } from '@albuomar/shared';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useColorScheme } from 'react-native';

export type ThemeMode = 'system' | 'light' | 'dark';
export type StatusPalette = Record<'paid' | 'partial' | 'unpaid' | 'exempt', { bg: string; ink: string }>;

export const fonts = {
  regular: 'Sans',
  medium: 'SansMedium',
  bold: 'SansBold',
  black: 'SansBlack',
  display: 'DisplayBlack',
  displayBold: 'DisplayBold',
  serif: 'SerifText',
  serifBold: 'SerifTextBold',
} as const;

export const fontAssets = {
  Sans: require('../../assets/fonts/thmanyahsans-Regular.otf'),
  SansMedium: require('../../assets/fonts/thmanyahsans-Medium.otf'),
  SansBold: require('../../assets/fonts/thmanyahsans-Bold.otf'),
  SansBlack: require('../../assets/fonts/thmanyahsans-Black.otf'),
  DisplayBlack: require('../../assets/fonts/thmanyahserifdisplay-Black.otf'),
  DisplayBold: require('../../assets/fonts/thmanyahserifdisplay-Bold.otf'),
  SerifText: require('../../assets/fonts/thmanyahseriftext-Regular.otf'),
  SerifTextBold: require('../../assets/fonts/thmanyahseriftext-Bold.otf'),
};

interface ThemeValue {
  mode: ThemeMode;
  setMode: (m: ThemeMode) => void;
  /** الخط الكبير لكبار السن (١ أو ١٫١٥) */
  fontScale: number;
  setLargeText: (on: boolean) => void;
  dark: boolean;
  c: ThemeColors;
  status: StatusPalette;
}

const Ctx = createContext<ThemeValue | null>(null);
const KEY = 'albuomar.theme';
const KEY_LARGE = 'albuomar.largeText';

export function AppThemeProvider({ children }: { children: ReactNode }) {
  const system = useColorScheme();
  const [mode, setModeState] = useState<ThemeMode>('system');
  const [large, setLarge] = useState(false);

  useEffect(() => {
    AsyncStorage.multiGet([KEY, KEY_LARGE]).then(([[, v], [, l]]) => {
      if (v === 'light' || v === 'dark' || v === 'system') setModeState(v);
      setLarge(l === '1');
    }).catch(() => {});
  }, []);

  const value = useMemo<ThemeValue>(() => {
    const dark = mode === 'dark' || (mode === 'system' && system === 'dark');
    return {
      mode,
      setMode: (m) => {
        setModeState(m);
        AsyncStorage.setItem(KEY, m).catch(() => {});
      },
      fontScale: large ? 1.15 : 1,
      setLargeText: (on) => {
        setLarge(on);
        AsyncStorage.setItem(KEY_LARGE, on ? '1' : '0').catch(() => {});
      },
      dark,
      c: dark ? palette.dark : palette.light,
      status: dark ? statusColors.dark : statusColors.light,
    };
  }, [mode, system, large]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useTheme(): ThemeValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useTheme outside provider');
  return v;
}
