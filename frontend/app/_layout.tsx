import { Slot } from 'expo-router';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { StatusBar } from 'expo-status-bar';
import { useFonts } from 'expo-font';
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { SpaceGrotesk_700Bold } from '@expo-google-fonts/space-grotesk/700Bold';
import { SafeAreaView } from 'react-native-safe-area-context';
import { CustomFonts } from '../src/components/UI';
import { fonts, ui } from '../src/theme';

export default function Root() {
  const [loaded] = useFonts({
    [fonts.body]: Inter_400Regular,
    [fonts.medium]: Inter_600SemiBold,
    [fonts.heading]: SpaceGrotesk_700Bold,
  });
  return <CustomFonts.Provider value={loaded}>
    <StatusBar style="light" />
    <GestureHandlerRootView style={ui.fill}>
      <SafeAreaView style={ui.fill}><Slot /></SafeAreaView>
    </GestureHandlerRootView>
  </CustomFonts.Provider>;
}
