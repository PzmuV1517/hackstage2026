import { useState } from 'react';
import { Platform, Share, View } from 'react-native';
import { AtSign, ChevronRight, Image, LockKeyhole, Mail, UserRound } from 'lucide-react-native';
import type { Profile } from '../../../contract/types';
import { agreementHistory, closeAccount, editProfile, exportData, listSessions, revokeSession, updateEmail, updatePassword } from '../api';
import { Button, Label } from '../components/UI';
import { useResource } from '../hooks/useResource';
import { color, space, ui } from '../theme';
import { forgetSession, signOut, updateProfile } from './account';
import { media, Pill, Rise } from './Media';
import { Field } from './ProfileForm';

const options = ['Edit profile', 'Change email', 'Change password', 'Active sessions', 'Agreement history', 'Export my data', 'Delete account'] as const;
type Option = typeof options[number];

async function download(data: Record<string, unknown>) {
  const json = JSON.stringify(data, null, 2);
  if (Platform.OS !== 'web') {
    await Share.share({ message: json, title: 'Private Crowdly account data' });
    return;
  }
  const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'crowdly-account.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function Devices() {
  const sessions = useResource(listSessions);
  const [error, setError] = useState('');
  async function revoke(id?: string) {
    try {
      if (!id) return await signOut(true);
      await revokeSession(id);
      sessions.retry();
    } catch (e) { setError(e instanceof Error ? e.message : 'Please try again.'); }
  }
  return <Rise>
    {sessions.data?.items.map(session => <View key={session.id}>
      <Label>{session.device}{session.current ? ' · This device' : ''}</Label>
      <Label style={media.sub}>Last active {new Date(session.lastActivityAt).toLocaleString()}</Label>
      {!session.current && <Button onPress={() => revoke(session.id)}><Label style={ui.small}>Sign out this device</Label></Button>}
    </View>)}
    <Label style={media.sub}>{error || sessions.error || (sessions.data ? '' : 'Loading…')}</Label>
    <Pill label="Sign out everywhere" secondary onPress={() => revoke()} />
  </Rise>;
}

function History() {
  const history = useResource(agreementHistory);
  if (!history.data) return <Label style={media.sub}>{history.error ?? 'Loading…'}</Label>;
  return <Rise>
    {!history.data.items.length && <Label style={media.sub}>No agreement accepted.</Label>}
    {history.data.items.map(entry => <View key={entry.id} style={{ gap: space.sm }}>
      <Label>Version {entry.version} · {new Date(entry.acceptedAt).toLocaleString()}</Label>
      <Label selectable style={media.sub}>{entry.document ?? 'Historical text unavailable.'}</Label>
    </View>)}
  </Rise>;
}

function Change({ option, user }: { option: Option; user: Profile }) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [name, setName] = useState(user.name);
  const [username, setUsername] = useState(user.username);
  const [avatar, setAvatar] = useState(user.avatarUrl ?? '');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState(false);
  const deleting = option === 'Delete account';

  async function submit() {
    if (busy || !current) return;
    if (deleting && !confirm) { setConfirm(true); return; }
    setBusy(true);
    setMessage('');
    try {
      switch (option) {
        case 'Edit profile':
          updateProfile(await editProfile({ currentPassword: current, name: name.trim(), username: username.trim(), avatarUrl: avatar.trim() || null }));
          setMessage('Profile updated.');
          break;
        case 'Change email':
          await updateEmail(current, next.trim());
          await forgetSession();
          break;
        case 'Change password':
          await updatePassword(current, next);
          await forgetSession();
          break;
        case 'Export my data':
          await download(await exportData(current));
          break;
        case 'Delete account':
          await closeAccount(current);
          await forgetSession();
          break;
      }
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Please try again.'); }
    finally { setCurrent(''); setNext(''); setConfirm(false); setBusy(false); }
  }
  return <Rise>
    {option === 'Edit profile' && <>
      <Field icon={UserRound} label="Name" value={name} onChangeText={setName} />
      <Field icon={AtSign} label="Username" value={username} onChangeText={setUsername} />
      <Field icon={Image} label="Avatar URL" placeholder="https://" value={avatar} onChangeText={setAvatar} />
    </>}
    {option === 'Change email' && <>
      <Field icon={Mail} label="New email" keyboardType="email-address" value={next} onChangeText={setNext} />
      <Label style={media.sub}>Check this address carefully. It will receive password reset links immediately. You’ll need to sign in again on all devices.</Label>
    </>}
    {option === 'Change password' && <Field icon={LockKeyhole} label="New password" secureTextEntry autoComplete="new-password"
      placeholder="At least 15 characters" value={next} onChangeText={setNext} />}
    {deleting && <Label style={media.sub}>This permanently closes the account and hides your contributions. Media erasure needs review. Existing collaborative exports may remain.</Label>}
    {option === 'Export my data' && <Label style={media.sub}>Your private JSON includes account details, location and media metadata. Keep it safe.</Label>}
    <Field icon={LockKeyhole} label="Current password" secureTextEntry autoComplete="current-password" value={current}
      onChangeText={value => { setCurrent(value); setConfirm(false); }} />
    {!!message && <Label accessibilityLiveRegion="polite" style={media.sub}>{message}</Label>}
    <Pill label={busy ? 'Please wait…' : confirm ? 'Confirm deletion' : option === 'Edit profile' ? 'Save changes' : option}
      onPress={submit} disabled={busy || !current} secondary={deleting} />
  </Rise>;
}

export function AccountSecurity({ user }: { user: Profile }) {
  const [selected, set] = useState<Option>();
  return <View style={ui.line}>
    {options.map(option => <View key={option}>
      <Button style={ui.between} aria-expanded={selected === option} onPress={() => set(selected === option ? undefined : option)}>
        <Label>{option}</Label><ChevronRight size={18} color={color.secondary} />
      </Button>
      {selected === option && (option === 'Active sessions' ? <Devices /> : option === 'Agreement history' ?
        <History /> : <Change option={option} user={user} />)}
    </View>)}
  </View>;
}
