import { useEffect, useState } from 'react';
import Animated, { interpolateColor, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from 'react-native-reanimated';
import { StyleSheet, TextInput, View, type TextInputProps } from 'react-native';
import { ArrowRight, AtSign, CalendarDays, Eye, EyeOff, LockKeyhole, Mail, UserRound, type LucideIcon } from 'lucide-react-native';
import { ApiError, currentAgreement, requestReset, resetPassword } from '../api';
import { useResource } from '../hooks/useResource';
import { Button, Label } from '../components/UI';
import { color, fonts, radius, space, ui } from '../theme';
import { forgetSession, openProfile } from './account';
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

export function Field({ label, icon: Icon, children, ...input }: TextInputProps & { label: string; icon: LucideIcon }) {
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
  const agreement = useResource(currentAgreement);
  const [notice, setNotice] = useState('');
  const [forgot, setForgot] = useState(false);
  const [otp, setOtp] = useState<string>();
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
    if (register === next && !forgot) return;
    setForgot(false);
    setOtp(undefined);
    setNotice('');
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
    if (!agreement.data) return agreement.error ?? 'Loading agreement…';
    if (!accepted) return 'Accept the Content Usage Agreement to create an account.';
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) return 'Enter a valid email address.';
    if (!/^[\p{L}\p{M}\p{N}_.-]{1,32}$/u.test(username.trim())) return 'Use 1–32 letters, numbers, periods, underscores or hyphens for your username.';
    if (!name.trim()) return 'Enter your name.';
    if (!birth) return 'Enter a valid birthday in DD/MM/YYYY format, up to today.';
    if (Array.from(password).length < 15 || Array.from(password).length > 256) return 'Use 15–256 characters for your password.';
  }
  const reason = register && missing();
  function startReset() {
    setPassword('');
    setOtp(undefined);
    setError('');
    setNotice('');
    setEmail(identifier.includes('@') ? identifier : email);
    setForgot(true);
  }

  async function submit() {
    if (saving || reason) return;
    if (!forgot && !register && (!identifier.trim() || !password)) {
      return setError('Enter your email or username and password.');
    }
    setSaving(true);
    setError('');
    try {
      setNotice('');
      if (forgot) {
        await requestReset(email.trim());
        switchMode(false);
        setNotice('If the address is eligible, check your inbox for a one-time link. Allow a minute before requesting another.');
      } else if (register && birth && agreement.data) {
        await openProfile({ email: email.trim(), username: username.trim(), name: name.trim(), birthday: birth, password,
          agreement: { accepted: true, version: agreement.data.version } });
      } else {
        await openProfile({ identifier: identifier.trim(), password, otp });
      }
    } catch (e) {
      if (e instanceof ApiError && e.code === 'MFA_REQUIRED') setOtp('');
      if (e instanceof ApiError && e.code === 'PASSWORD_RESET_REQUIRED') startReset();
      if (e instanceof ApiError && e.code === 'AGREEMENT_VERSION_OUTDATED') { setAccepted(false); agreement.retry(); }
      setError(e instanceof Error ? e.message : 'Could not open your profile. Try again.');
    } finally {
      setSaving(false);
    }
  }

  if (forgot) return <View style={[ui.panel, styles.card]}>
    <Label style={ui.heading}>Reset your password</Label>
    <Field label="Email" icon={Mail} placeholder="you@example.com" autoComplete="email" keyboardType="email-address"
      {...field(email, setEmail)} />
    {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
    <Action label={saving ? 'Requesting…' : 'Send reset link'}
      icon={Mail} onPress={submit} disabled={saving || !email.trim()} />
    <Button disabled={saving} onPress={() => switchMode(false)}><Label>Back to sign in</Label></Button>
  </View>;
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
      <Label style={ui.small}>{register ? 'Your username is public. Your details stay private.' : 'Access your videos and create clips.'}</Label>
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
    <Field label="Password" icon={LockKeyhole} placeholder={register ? 'At least 15 characters' : 'Enter your password'}
      autoComplete={register ? 'new-password' : 'current-password'} secureTextEntry={!visible}
      returnKeyType="done" onSubmitEditing={submit} {...field(password, setPassword)}>
      <Button accessibilityLabel={visible ? 'Hide password' : 'Show password'} onPress={() => setVisible(!visible)}>
        {visible ? <EyeOff size={19} color={color.secondary} /> : <Eye size={19} color={color.secondary} />}
      </Button>
    </Field>
    {otp !== undefined && <Field label="Authenticator code" icon={LockKeyhole} keyboardType="number-pad"
      autoComplete="one-time-code" value={otp} onChangeText={setOtp} />}
    {register && <AgreementCard terms={agreement.data?.document} checked={accepted} change={value => { setAccepted(value); setError(''); }} disabled={saving || !agreement.data} />}
    {register && !!agreement.error && <Button onPress={agreement.retry}><Label>Retry agreement</Label></Button>}
    {!!notice && <Label accessibilityLiveRegion="polite" style={ui.small}>{notice}</Label>}
    {!!reason && <Label accessibilityLiveRegion="polite" style={[ui.small, { lineHeight: 19 }]}>{reason}</Label>}
    {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
    {register ? <CreateAccount disabled={!!reason || saving} saving={saving} submit={submit} /> :
      <Action label={saving ? 'Signing in…' : 'Sign in'} icon={ArrowRight} onPress={submit} disabled={saving} />}
    {!register && <View style={[ui.between, { flexWrap: 'wrap' }]}>
      <Button disabled={saving} onPress={startReset}><Label style={ui.small}>Forgot password?</Label></Button>
    </View>}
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

export function readResetToken(fragment?: string) {
  return /^reset=([\w-]{43})$/.exec(fragment ?? '')?.[1];
}

export function ResetPassword({ token, close }: { token: string; close: () => void }) {
  const [password, setPassword] = useState('');
  const [state, setState] = useState<'idle' | 'working' | 'complete'>('idle');
  const [error, setError] = useState('');
  const busy = state === 'working';

  async function submit() {
    if (busy) return;
    setError('');
    setState('working');
    try {
      await resetPassword(token, password);
      setPassword('');
      await forgetSession();
      setState('complete');
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not confirm your link.');
      setState('idle');
    }
  }

  return <View style={[ui.panel, styles.card]}>
    <Label style={ui.heading}>{state === 'complete' ? 'Password updated' : 'Reset password'}</Label>
    {state !== 'complete' && <>
      <Field icon={LockKeyhole} label="New password" placeholder="At least 15 characters" secureTextEntry
        autoComplete="new-password" value={password} onChangeText={setPassword} />
      {!!error && <Label accessibilityRole="alert" style={{ color: color.sponsor }}>{error}</Label>}
      <Action label={busy ? 'Checking…' : 'Reset password'} icon={ArrowRight} onPress={submit}
        disabled={busy || Array.from(password).length < 15} />
    </>}
    <Button disabled={busy} onPress={close}><Label style={{ color: color.accent }}>Continue to Crowdly</Label></Button>
  </View>;
}
