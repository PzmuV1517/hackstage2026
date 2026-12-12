import { useEffect, useState } from 'react';
import Animated, { interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { CONTENT_VERSION } from '../../../contract/types';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { ArrowRight, AtSign, CalendarDays, Eye, EyeOff, LockKeyhole, Mail, UserRound, type LucideIcon } from 'lucide-react-native';
import { USE_MOCKS } from '../api';
import { Button, Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { openProfile } from './account';
import { AgreementCard } from './Agreement';
import { Action } from './Screen';

function birthdayInput(value: string) {
  const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (iso) return [iso[3], iso[2], iso[1]].join('/');
  return value.replace(/\D/g, '').slice(0, 8).replace(/^(\d{2})(\d)/, '$1/$2').replace(/^(\d{2}\/\d{2})(\d)/, '$1/$2');
}

function birthdayISO(value: string) {
  const [day, month, year] = value.split('/');
  if (year?.length !== 4 || year === '0000') return;
  const iso = [year, month, day].join('-');
  const date = new Date(iso + 'T00:00:00Z');
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== iso || date.getTime() > Date.now()) return;
  return iso;
}

function Field({ label, icon: Icon, children, ...input }: TextInputProps & { label: string; icon: LucideIcon }) {
  const [focused, setFocused] = useState(false);
  return <View style={{ gap: space.xs }}>
    <Label style={styles.label}>{label}</Label>
    <View style={[ui.row, styles.field, focused && { borderColor: color.accent }]}>
      <Icon color={focused ? color.accent : color.secondary} size={18} />
      <TextInput autoCapitalize="none" autoCorrect={false} accessibilityLabel={label}
        onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
        placeholderTextColor={color.muted} selectionColor={color.accent} style={styles.input} {...input} />
      {children}
    </View>
  </View>;
}

function CreateAccount({ disabled, saving, submit }: { disabled: boolean; saving: boolean; submit: () => void }) {
  const still = useReducedMotion();
  const active = useSharedValue(0);
  useEffect(() => {
    active.value = still ? Number(!disabled) : withTiming(Number(!disabled), { duration: 200 });
  }, [disabled, still]);
  const fill = useAnimatedStyle(() => ({ backgroundColor: interpolateColor(active.value, [0, 1], [color.raised, color.accent]) }));
  const text = useAnimatedStyle(() => ({ color: interpolateColor(active.value, [0, 1], [color.secondary, color.bg]) }));
  return <Animated.View style={[{ borderRadius: radius.pill }, fill]}>
    <Button disabled={disabled} accessibilityState={{ disabled }} onPress={submit} style={{ minHeight: 50 }}>
      <Animated.Text style={[{ fontFamily: fonts.medium, fontSize: 16 }, text]}>{saving ? 'Creating account…' : 'Create account'}</Animated.Text>
    </Button>
  </Animated.View>;
}

export function ProfileForm() {
  const [register, setRegister] = useState(false);
  const [email, setEmail] = useState('');
  const [username, setUsername] = useState('');
  const [name, setName] = useState('');
  const [birthday, setBirthday] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [accepted, setAccepted] = useState(false);

  function switchMode(next: boolean) {
    if (register === next) return;
    setRegister(next);
    setAccepted(false);
    setPassword('');
    setVisible(false);
    setError('');
  }

  function field(value: string, set: (value: string) => void) {
    return { value, editable: !saving, onChangeText: (text: string) => { set(text); setError(''); } };
  }

  const birth = birthdayISO(birthday);
  function missing() {
    if (!accepted) return 'Accept the Content Usage Agreement to create an account.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Enter a valid email address.';
    if (!/^[\p{L}\p{M}\p{N}_.-]{1,32}$/u.test(username.trim())) return 'Use 1–32 letters, numbers, periods, underscores or hyphens for your username.';
    if (!name.trim()) return 'Enter your name.';
    if (!birth) return 'Enter a valid birthday in DD/MM/YYYY format, up to today.';
    if (Array.from(password).length < 8) return 'Use at least 8 characters for your password.';
  }
  const reason = register && missing();

  async function submit() {
    if (saving || reason) return;
    if (!register && (!identifier.trim() || !password)) {
      return setError('Enter your email or username and password.');
    }
    setSaving(true);
    setError('');
    try {
      await openProfile(register && birth
        ? { email: email.trim(), username: username.trim(), name: name.trim(), birthday: birth, password,
          agreement: { accepted: true, version: CONTENT_VERSION } }
        : { identifier: identifier.trim(), password });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not open your profile. Try again.');
    } finally {
      setSaving(false);
    }
  }

  return <View style={[ui.panel, styles.card]}>
    <View style={[ui.row, styles.tabs]}>
      {['Sign in', 'Sign up'].map((label, index) => {
        const selected = register === (index === 1);
        return <Button key={label} accessibilityRole="tab" aria-selected={selected} accessibilityState={{ selected }}
          disabled={saving} onPress={() => switchMode(index === 1)}
          style={{ flex: 1, backgroundColor: selected ? color.border : 'transparent' }}>
          <Label style={{ fontFamily: fonts.medium, color: selected ? color.accent : color.secondary }}>{label}</Label>
        </Button>;
      })}
    </View>
    <View style={{ gap: space.xs }}>
      <Label accessibilityRole="header" style={[ui.heading, { fontSize: 24 }]}>
        {register ? 'Create your profile' : 'Welcome back'}
      </Label>
      <Label style={ui.small}>{USE_MOCKS ? 'Demo on this device only. Use sample details.' :
        register ? 'Your username is public. Your details stay private.' : 'Access your videos and create clips.'}</Label>
    </View>
    {register ? <>
      <Field label="Email" icon={Mail} placeholder="you@example.com" autoComplete="email" keyboardType="email-address"
        maxLength={254} {...field(email, setEmail)} />
      <Field label="Username" icon={AtSign} placeholder="Choose a username" autoComplete="username"
        maxLength={32} {...field(username, setUsername)} />
      <Field label="Name" icon={UserRound} placeholder="Your name" autoComplete="name" autoCapitalize="words"
        maxLength={100} {...field(name, setName)} />
      <Field label="Birthday" icon={CalendarDays} placeholder="DD/MM/YYYY" keyboardType="number-pad"
        {...field(birthday, text => setBirthday(birthdayInput(text)))} />
    </> : <Field label="Email or username" icon={UserRound} placeholder="Email or username"
      autoComplete="username" maxLength={254} {...field(identifier, setIdentifier)} />}
    <Field label="Password" icon={LockKeyhole} placeholder={register ? 'At least 8 characters' : 'Enter your password'}
      autoComplete={register ? 'new-password' : 'current-password'} secureTextEntry={!visible}
      maxLength={128} returnKeyType="done" onSubmitEditing={submit} {...field(password, setPassword)}>
      <Button accessibilityLabel={visible ? 'Hide password' : 'Show password'} onPress={() => setVisible(!visible)}>
        {visible ? <EyeOff size={19} color={color.secondary} /> : <Eye size={19} color={color.secondary} />}
      </Button>
    </Field>
    {register && <AgreementCard checked={accepted} change={value => { setAccepted(value); setError(''); }} disabled={saving} />}
    {!!reason && <Label accessibilityLiveRegion="polite" style={[ui.small, { lineHeight: 19 }]}>{reason}</Label>}
    {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
    {register ? <CreateAccount disabled={!!reason || saving} saving={saving} submit={submit} /> :
      <Action label={saving ? 'Signing in…' : 'Sign in'} icon={ArrowRight} onPress={submit} disabled={saving} />}
  </View>;
}

const styles = StyleSheet.create({
  card: { width: '100%', maxWidth: 480, alignSelf: 'center', padding: space.lg, gap: space.md },
  tabs: { backgroundColor: color.bg, borderRadius: radius.pill, padding: space.xs, gap: 0 },
  label: { fontSize: 13, fontFamily: fonts.medium },
  field: { minHeight: 48, paddingLeft: space.md, paddingRight: space.xs, backgroundColor: color.bg,
    borderRadius: radius.md, borderColor: color.border, borderWidth: 1 },
  input: { flex: 1, minWidth: 0, minHeight: 46, color: color.text, fontSize: 16, fontFamily: fonts.body },
});
