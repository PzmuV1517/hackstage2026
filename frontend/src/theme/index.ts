import { StyleSheet } from 'react-native';

export const color = {
  bg: '#0B0B0B', surface: '#151515', raised: '#1E1E1E', border: '#292929',
  accent: '#C5FF38', text: '#F5F5F5', secondary: '#A1A1A1', muted: '#737373',
  error: '#FF3848', vip: '#C2A0FF', food: '#FFC16B', gate: '#85CCFF', sponsor: '#FF8888',
  terrain: '#191C1E', road: '#303438', scrim: '#0009', shadow: '#080909', chart: '#656967',
  purple: '#A855F7', glass: '#12131bec', rim: '#ffffff27', silver: '#e7e6f0',
};
export const fonts = { body: 'Inter', medium: 'InterSemiBold', heading: 'SpaceGrotesk' };
export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 14, lg: 20, pill: 999 };
export const icon = { sm: 16, md: 20, lg: 24 };
export const breakpoint = { tablet: 720, desktop: 1024, short: 600 };
export const duration = { feedback: 120, transition: 200 };
export const ui = StyleSheet.create({
  fill: { flex: 1, backgroundColor: color.bg },
  center: { alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  between: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: space.sm },
  panel: { backgroundColor: color.surface, borderRadius: radius.lg, borderColor: color.border, borderWidth: 1, padding: space.xl, gap: space.lg },
  title: { fontSize: 32, letterSpacing: -1.3, fontFamily: fonts.heading },
  heading: { fontSize: 20, letterSpacing: -0.5, fontFamily: fonts.heading },
  small: { color: color.secondary, fontSize: 13 },
  number: { fontVariant: ['tabular-nums'] },
  line: { borderTopWidth: 1, borderColor: color.border },
  control: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: radius.pill },
});
