import { useState } from 'react';
import { TextInput, View } from 'react-native';
import { ArrowRight, AtSign } from 'lucide-react-native';
import { USE_MOCKS } from '../api';
import { Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { openProfile } from './account';
import { Action } from './Screen';

export function ProfileForm() {
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  async function submit() {
    if (saving) return;
    const username = name.trim();
    if (!/^[\p{L}\p{M}\p{N}_.-]{1,32}$/u.test(username)) {
      setError('Use 1–32 letters, numbers, periods, underscores or hyphens.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await openProfile(username);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open your profile.');
    } finally {
      setSaving(false);
    }
  }

  return <View style={ui.panel}>
    <Label style={ui.heading}>Choose your username</Label>
    <Label style={ui.small}>{USE_MOCKS ? 'Your demo profile is saved on this device.' :
      'Use a new name to create a profile or enter an existing one to open it.'}</Label>
    <View style={[ui.row, { backgroundColor: color.bg, borderRadius: radius.md, paddingHorizontal: space.lg }]}>
      <AtSign color={color.secondary} size={19} />
      <TextInput value={name} onChangeText={value => { setName(value); setError(''); }}
        accessibilityLabel="Username" autoCapitalize="none" autoCorrect={false} editable={!saving}
        onSubmitEditing={submit} returnKeyType="done" placeholder="username" placeholderTextColor={color.muted}
        style={{ flex: 1, minHeight: 54, color: color.text, fontSize: 17, fontFamily: fonts.medium }} />
    </View>
    {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
    <Action label={saving ? 'Opening…' : 'Continue'} icon={ArrowRight} onPress={submit}
      disabled={!name.trim() || saving} />
  </View>;
}
