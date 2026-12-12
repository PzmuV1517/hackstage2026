import { useState } from 'react';
import { View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { RefreshCw, Wallet } from 'lucide-react-native';
import { USE_MOCKS } from '../../../../src/api';
import { AnimatedTabs, Press } from '../../../../src/components/AnimatedTabs';
import { Label } from '../../../../src/components/UI';
import { Notice } from '../../../../src/missions/Shared';
import { resetPreviews } from '../../../../src/missions/store/demo';
import { points } from '../../../../src/missions/store/model';
import { Empty, StorePage, s } from '../../../../src/missions/store/StoreUI';
import { RewardTicket } from '../../../../src/missions/store/Ticket';
import { useStore } from '../../../../src/missions/store/useStore';
import { styles } from '../../../../src/missions/styles';
import { Rise } from '../../../../src/player/Media';
import { color, ui } from '../../../../src/theme';

const tabs = ['Active', 'Used', 'Expired'].map(label => ({ label }));

export default function Mine() {
  const state = useStore({ watch: true });
  const { status } = useLocalSearchParams<{ status?: string }>();
  const [tab, select] = useState(status === 'used' ? 1 : status === 'expired' ? 2 : 0);
  const [reset, setReset] = useState(false);
  const [error, setError] = useState('');
  const { data } = state;
  const items = data?.vouchers.filter(v => v.status === tabs[tab].label.toLowerCase()) ?? [];
  return <StorePage state={state} title="My Rewards" back={() => router.dismissTo('/missions/store')}>
    {data && <>
      <Press accessibilityLabel="Points and transaction history" style={[s.panel, ui.between]} onPress={() => router.push('/missions/wallet')}>
        {[['Available', data.available], ['Earned', data.earned], ['Spent', data.spent]].map(([label, amount], i) =>
          <View key={label} style={{ gap: 5 }}>
            <Label style={styles.small}>{label}</Label>
            <Label style={[s.amount, { color: i ? color.text : color.accent, fontSize: 16 }]}>{points(Number(amount))}</Label>
          </View>)}
        <Wallet color={color.accent} size={19} />
      </Press>
      <AnimatedTabs mode="missions" tabs={tabs} index={tab} select={select} />
      {data.demo && <Label style={s.demo}>Demo only · Not valid at the festival</Label>}
      <Rise key={tab}>
        {items.length ? items.map(ticket => <RewardTicket ticket={ticket} key={ticket.id} />) :
          <Empty text={['No active rewards yet.', 'No rewards have been used.', 'No expired rewards.'][tab]} />}
      </Rise>
      <View style={ui.between}>
        <Press style={ui.control} onPress={() => router.dismissTo('/missions/store')}><Label style={s.link}>Back to Store</Label></Press>
        <Press style={[ui.row, ui.control]} onPress={state.refresh}>
          <RefreshCw size={15} color={color.text} /><Label style={styles.small}>Refresh</Label>
        </Press>
      </View>
      {USE_MOCKS && data.vouchers.length > 0 && <View style={ui.row}>
        <Press style={ui.control} onPress={async () => {
          if (!reset) return setReset(true);
          try { await resetPreviews(state.owner); await state.refresh(); setReset(false); }
          catch { setError('Could not reset these previews.'); }
        }}><Label style={styles.small}>{reset ? 'Confirm reset' : 'Reset local previews'}</Label></Press>
        {reset && <Press style={ui.control} onPress={() => setReset(false)}><Label style={s.link}>Cancel</Label></Press>}
      </View>}
      {!!error && <Notice>{error}</Notice>}
    </>}
  </StorePage>;
}
