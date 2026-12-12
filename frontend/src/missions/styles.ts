import { StyleSheet } from 'react-native';
import { color, fonts, ui } from '../theme';

export const styles = StyleSheet.create({
  page: { width: '100%', maxWidth: 620, alignSelf: 'center', flexGrow: 1, paddingHorizontal: 17, paddingBottom: 36, gap: 17 },
  surface: {
    backgroundColor: '#171619', borderRadius: 19, overflow: 'hidden', borderColor: '#363438', borderWidth: 1,
    boxShadow: 'inset 0px -14px 28px #08080d42',
  },
  panel: { ...ui.panel, backgroundColor: '#171619', borderColor: '#343236', padding: 16, gap: 12 },
  section: { fontFamily: fonts.heading, fontSize: 20, lineHeight: 24, letterSpacing: -0.65 },
  title: { fontFamily: fonts.heading, fontSize: 26, lineHeight: 28, letterSpacing: -0.85 },
  body: { color: '#ccc8d2', fontSize: 14, lineHeight: 20, letterSpacing: -0.2 },
  small: { color: '#bfbac6', fontSize: 12, lineHeight: 17 },
  tag: { fontFamily: fonts.medium, fontSize: 11, letterSpacing: -0.1 },
  badge: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 5, alignSelf: 'flex-start' },
  circle: { ...ui.center, width: 36, height: 36, borderRadius: 18, backgroundColor: '#28242c' },
  image: { ...StyleSheet.absoluteFill, width: '100%', height: '100%' },
});
