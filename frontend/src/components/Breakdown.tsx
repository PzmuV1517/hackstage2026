import { View } from 'react-native';
import { Label } from './UI';
import { color, ui } from '../theme';

export function Breakdown({ title, rows }: { title: string; rows: [string, string | number][] }) {
  return <View style={[ui.panel, { flexGrow: 1, flexBasis: 390, maxWidth: '100%' }]}>
    <Label style={ui.heading}>{title}</Label>
    {!rows.length && <Label style={ui.small}>No data available.</Label>}
    {rows.map(([name, value], i) => <View key={i} style={ui.between}>
      <Label style={{ flex: 1, color: color.secondary }}>{name}</Label>
      <Label style={ui.number}>{value}</Label>
    </View>)}
  </View>;
}
