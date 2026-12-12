import { useMemo, useState } from 'react';
import { View, useWindowDimensions } from 'react-native';
import { setStringAsync } from 'expo-clipboard';
import { CalendarDays, ChevronDown, Copy, Gift, MapPin } from 'lucide-react-native';
import Svg, { Path } from 'react-native-svg';
import { toQR } from 'toqr';
import type { Voucher } from '../../../../contract/types';
import { Press } from '../../components/AnimatedTabs';
import { Label } from '../../components/UI';
import { color, fonts, ui } from '../../theme';
import { styles } from '../styles';
import { period, points } from './model';
import { Line, s } from './StoreUI';

// Encode only the opaque active ticket returned by the authenticated server.
// Four modules of white space on every edge keep the code readable on a dark screen.
function VoucherQR({ code, large }: { code: string; large: boolean }) {
  const { side, path } = useMemo(() => {
    const bits = toQR(code);
    const n = Math.sqrt(bits.length);
    let path = '';
    bits.forEach((value, i) => {
      if (value) path += 'M' + (i % n + 4) + ' ' + (Math.floor(i / n) + 4) + 'h1v1h-1Z';
    });
    return { side: n + 8, path };
  }, [code]);
  const size = side * (large ? 6 : 3);
  return <View style={{ backgroundColor: '#fff', borderRadius: 5, overflow: 'hidden' }} accessible accessibilityLabel="Voucher QR code">
    <Svg height={size} width={size} viewBox={'0 0 ' + side + ' ' + side}><Path fill="#090912" d={path} /></Svg>
  </View>;
}

const labels = { active: 'Active', used: 'Used', expired: 'Expired' };
export function RewardTicket({ ticket }: { ticket: Voucher }) {
  const [expanded, setExpanded] = useState(false);
  const [copy, setCopy] = useState('Copy code');
  const narrow = useWindowDimensions().width < 380;
  const active = ticket.status === 'active';
  const dim = active ? color.accent : color.secondary;
  const code = active ? ticket.code : null;
  return <View style={[s.panel, { gap: 0, borderRadius: 19, padding: 0, overflow: 'hidden', backgroundColor: '#1b1b20' }]}>
    <Press accessibilityLabel={'View voucher · ' + ticket.title} accessibilityState={{ expanded }} onPress={() => setExpanded(!expanded)}
      style={{ flexDirection: 'row', alignItems: 'stretch' }}>
      <View style={[ui.center, { padding: narrow ? 7 : 14, borderRightWidth: 1, borderStyle: 'dashed', borderColor: '#61616c' }]}>
        {code ? <VoucherQR code={code} large={false} /> :
          <View style={[ui.center, { width: 70, gap: 8 }]}><Gift color={dim} size={32} />
            <Label style={s.small}>{active ? 'Preview' : labels[ticket.status]}</Label></View>}
      </View>
      <View style={{ flex: 1, gap: 10, paddingVertical: 15, paddingHorizontal: narrow ? 10 : 15 }}>
        <View style={[ui.between, { flexWrap: 'wrap', gap: 5 }]}>
          <Label style={{ fontFamily: fonts.heading, fontSize: 17, letterSpacing: -0.5 }}>{ticket.title}</Label>
          <View style={[s.badge, { borderColor: dim + '60', backgroundColor: dim + '0f', paddingVertical: 2, paddingHorizontal: 8 }]}>
            <Label style={[styles.tag, { color: dim }]}>{labels[ticket.status]}</Label>
          </View>
        </View>
        <Line icon={CalendarDays}>{period(ticket)}</Line>
        <Line icon={MapPin}>{ticket.location}</Line>
        <View style={ui.between}>
          <Label style={styles.small}>{expanded ? 'Hide details' : code ? 'Enlarge QR' : 'View details'}</Label>
          <ChevronDown size={16} color={color.secondary} style={{ transform: [{ rotate: expanded ? '180deg' : '0deg' }] }} />
        </View>
      </View>
    </Press>
    {expanded && <View style={[ui.line, { padding: 16, gap: 12 }]}>
      {!!code && <View style={[ui.center, { gap: 11 }]}>
        <VoucherQR code={code} large />
        <Label selectable style={s.small}>{code}</Label>
        <Press style={[ui.row, ui.control]} onPress={async () => {
          try { setCopy(await setStringAsync(code) ? 'Copied' : 'Select the code to copy'); }
          catch { setCopy('Select the code to copy'); }
        }}><Copy size={15} color={color.accent} /><Label style={s.link}>{copy}</Label></Press>
      </View>}
      <Label style={styles.body}>{ticket.conditions}</Label>
      <Label style={s.small}>Valid until {new Date(ticket.endsAt).toLocaleString('en-GB', { timeZone: 'Europe/Bucharest' })} · Bucharest</Label>
      <Label style={s.small}>{points(ticket.points)} · {ticket.usedAt ? 'Used' : 'Issued'} {new Date(ticket.usedAt ?? ticket.issuedAt).toLocaleDateString('en-GB')}</Label>
    </View>}
  </View>;
}
