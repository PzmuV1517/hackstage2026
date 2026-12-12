import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { CircleCheck, Gift } from 'lucide-react-native';
import Animated, { useReducedMotion, ZoomIn } from 'react-native-reanimated';
import { USE_MOCKS } from '../../../../src/api';
import { Press } from '../../../../src/components/AnimatedTabs';
import { Label } from '../../../../src/components/UI';
import { Empty, StoreAction, StorePage, s } from '../../../../src/missions/store/StoreUI';
import { RewardTicket } from '../../../../src/missions/store/Ticket';
import { points } from '../../../../src/missions/store/model';
import { useStore } from '../../../../src/missions/store/useStore';
import { styles } from '../../../../src/missions/styles';
import { color, ui } from '../../../../src/theme';

export default function Redeemed() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const state = useStore({ watch: true });
  const still = useReducedMotion();
  const ticket = state.data?.vouchers.find(row => row.id === id);
  const back = () => router.dismissTo('/missions/store');
  return <StorePage title="Store" state={state} back={back}>
    {ticket && state.data ? <>
      <View style={[s.panel, { paddingHorizontal: 10, paddingTop: 32, paddingBottom: 12, gap: 22 }]}>
        <View style={[ui.center, { gap: 10 }]}>
          <Animated.View entering={still ? undefined : ZoomIn.springify().damping(15)}
            style={{ borderRadius: 40, boxShadow: '0px 0px 48px #c5ff3838', marginBottom: 9 }}>
            <CircleCheck size={76} color={color.accent} strokeWidth={1.7} />
          </Animated.View>
          <Label accessibilityRole="header" style={[styles.title, { textAlign: 'center' }]}>
            {USE_MOCKS ? 'Preview saved' : 'Reward redeemed!'}
          </Label>
          <Label style={[styles.body, { fontSize: 15, textAlign: 'center' }]}>
            {ticket.status === 'active' ? 'Your ' + ticket.title + ' is ready.' : ticket.title}
          </Label>
          <Label style={s.link}>{points(state.data.available)} remaining</Label>
        </View>
        <RewardTicket ticket={ticket} />
        {state.data.demo && <Label style={[styles.small, { textAlign: 'center' }]}>Demo only · Not valid for festival entry or purchases.</Label>}
      </View>
      <StoreAction label="View in My Rewards" icon={Gift} secondary onPress={() => router.replace('/missions/store/mine')} />
      <Press accessibilityLabel="Back to Store" style={ui.control} onPress={back}><Label>Back to Store</Label></Press>
    </> : <Empty text="This voucher is not in your account." />}
  </StorePage>;
}
