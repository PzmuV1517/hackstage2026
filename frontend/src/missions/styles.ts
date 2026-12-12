import { StyleSheet } from 'react-native';
import { FadeInDown, FadeOut, LinearTransition } from 'react-native-reanimated';
import { color, fonts } from '../theme';

export const enter = (delay = 0) => FadeInDown.duration(230).delay(delay);
export const leave = FadeOut.duration(140);
export const move = LinearTransition.duration(225);
export const styles = StyleSheet.create({
  surface: {
    backgroundColor: '#16161d', borderRadius: 16, overflow: 'hidden',
    borderColor: '#36363f', borderWidth: 1, boxShadow: 'inset 0px -14px 28px #08080d42',
  },
  divider: { width: 1, alignSelf: 'stretch', marginVertical: 4, backgroundColor: '#565660' },
  section: { fontFamily: fonts.heading, fontSize: 22, lineHeight: 26, letterSpacing: -0.2, marginLeft: 2 },
  title: { fontFamily: fonts.heading, fontSize: 22, lineHeight: 23, letterSpacing: -0.1 },
  body: { color: '#c4c4d5', fontSize: 13, lineHeight: 18, letterSpacing: -0.2 },
  badge: { borderRadius: 20, paddingHorizontal: 10, paddingVertical: 4, alignSelf: 'flex-start' },
  badgeText: { fontFamily: fonts.medium, fontSize: 10, color: color.text },
  action: { fontFamily: fonts.heading, fontSize: 16, letterSpacing: -0.3 },
  image: { width: '100%', aspectRatio: 2.52, backgroundColor: '#141423' },
});
