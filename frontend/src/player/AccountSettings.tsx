import { useState } from 'react';
import { View } from 'react-native';
import { ChevronRight, LogOut, ShieldCheck } from 'lucide-react-native';
import type { Profile, RightsRequest } from '../../../contract/types';
import { currentAgreement, requestReview } from '../api';
import { Button, Label } from '../components/UI';
import { color, fonts, space, ui } from '../theme';
import { useResource } from '../hooks/useResource';
import { AccountSecurity } from './AccountSecurity';
import { hasAgreement, signOut } from './account';
import { LegalLinks, spaceKey } from './Agreement';
import { media, Pill, Rise } from './Media';
import { Sheet } from './Sheet';

const actions: Record<RightsRequest, string> = {
  access: 'Access my data', correction: 'Correct my data', erasure: 'Erase my data',
  restriction: 'Restrict processing', content: 'Review a content issue',
};

function Rights() {
  const [expanded, toggle] = useState(false);
  const [kind, select] = useState<RightsRequest>();
  const [busy, setBusy] = useState(false);
  const [message, set] = useState('');
  function choose(key: RightsRequest) {
    if (!busy) { select(key); set(''); }
  }
  async function submit() {
    if (!kind || busy) return;
    setBusy(true);
    try {
      await requestReview(kind);
      set('Request recorded for manual review. No account data has been changed.');
      select(undefined);
    } catch { set('Couldn’t save your request. Please try again.'); }
    finally { setBusy(false); }
  }
  return <View style={ui.line}>
    <Button style={ui.between} aria-expanded={expanded} accessibilityState={{ expanded }} onPress={() => toggle(!expanded)}>
      <Label>Privacy and content requests</Label><ChevronRight size={18} color={color.secondary} />
    </Button>
    {expanded && <Rise>
      <Label style={media.sub}>Delete individual items in Your moments. Choose a request for manual review. The team can follow up by email.</Label>
      <View>
        {(Object.keys(actions) as RightsRequest[]).map(key =>
          <Button key={key} accessibilityRole="radio" aria-checked={key === kind} accessibilityState={{ checked: key === kind }}
            onKeyDown={spaceKey(() => choose(key))} disabled={busy} onPress={() => choose(key)} style={{ alignItems: 'flex-start' }}>
            <Label style={{ color: key === kind ? color.accent : color.text }}>{actions[key]}</Label>
          </Button>)}
        {kind && <Pill disabled={busy} label={busy ? 'Saving…' : 'Submit request'} onPress={submit} />}
        {!!message && <Label accessibilityLiveRegion="polite" style={media.sub}>{message}</Label>}
      </View>
    </Rise>}
  </View>;
}

export function AccountSettings({ user, close, review }: { user: Profile; close: () => void; review: () => void }) {
  const [error, setError] = useState('');
  const [leaving, setLeaving] = useState(false);
  const document = useResource(currentAgreement);
  const current = hasAgreement(user) && (!document.data || document.data.version === user.agreement?.version);
  const { agreement } = user;
  async function leave() {
    setLeaving(true);
    try { await signOut(); }
    catch { setError('Couldn’t sign out. Check your connection and try again.'); }
    finally { setLeaving(false); }
  }
  return <Sheet title="Account settings" close={close}>
    <View style={{ gap: space.sm }}>
      <Label style={{ fontFamily: fonts.medium }}>{user.name}</Label>
      <Label style={media.sub}>@{user.username}</Label>
      <Label selectable style={media.sub}>{user.email}</Label>
      {user.birthday && <Label style={media.sub}>Birthday · {user.birthday.split('-').reverse().join('/')}</Label>}
    </View>
    <View style={[ui.line, { gap: space.sm, paddingTop: space.lg }]}>
      <View style={ui.row}><ShieldCheck size={20} color={color.accent} />
        <Label style={{ fontFamily: fonts.medium, flex: 1 }}>Content Usage Agreement</Label>
      </View>
      <Label style={{ color: current ? color.accent : color.food }}>{current ? 'Accepted' : agreement ? 'New version required' : 'Not accepted'}</Label>
      {agreement && <Label style={media.sub}>Version {agreement.version} · Accepted {new Date(agreement.acceptedAt).toLocaleDateString('en-GB', {
        day: 'numeric', month: 'short', year: 'numeric',
      })}</Label>}
      {!current && <Pill label="Review agreement" onPress={review} />}
      <LegalLinks terms={document.data?.document} />
    </View>
    <Rights />
    <AccountSecurity user={user} />
    {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
    <Pill secondary icon={LogOut} label={leaving ? 'Signing out…' : 'Sign out'} onPress={leave} disabled={leaving} />
  </Sheet>;
}
