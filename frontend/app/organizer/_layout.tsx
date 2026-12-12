import { Slot, router } from 'expo-router';
import { View } from 'react-native';
import { Button, Label, Wordmark } from '../../src/components/UI';
import { color, space, ui } from '../../src/theme';

export default function OrganizerLayout() {
  return <View style={ui.fill}>
    <View style={[ui.between, { padding: space.lg }]}>
      <Wordmark compact />
      <View style={ui.row}>
        <Button onPress={() => router.navigate('/organizer')}><Label style={{ color: color.accent }}>Dashboard</Label></Button>
        <Button onPress={() => router.navigate('/organizer/inference')}><Label style={{ color: color.accent }}>Inference debug</Label></Button>
        <Button onPress={() => router.navigate('/map')}><Label style={{ color: color.accent }}>Festival map</Label></Button>
      </View>
    </View>
    <View style={[ui.line, ui.fill]}><Slot /></View>
  </View>;
}
