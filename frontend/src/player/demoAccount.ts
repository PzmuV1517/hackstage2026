import AsyncStorage from '@react-native-async-storage/async-storage';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { uuid } from 'expo';
import { CONTENT_VERSION, type Acceptance, type AgreementRecord, type Profile, type SignIn, type SignUp } from '../../../contract/types';

// Offline fixtures are isolated from server accounts. The random profile ID doubles as a salt.
type DemoAccount = { profile: Profile; verifier: string; history?: AgreementRecord[] };
const accountsKey = 'crowdly.demo.accounts';
const sessionKey = 'crowdly.demo.active';

async function accounts(): Promise<DemoAccount[]> {
  return JSON.parse(await AsyncStorage.getItem(accountsKey) ?? '[]');
}

async function verifier(password: string, id: string) {
  return bytesToHex(await pbkdf2Async(sha256, password, id, { c: 600000 }));
}

function acceptance(input: Acceptance): AgreementRecord {
  if (input?.accepted !== true || input.version !== CONTENT_VERSION) throw new Error('Review the current Content Usage Agreement.');
  return { ...input, acceptedAt: new Date().toISOString() };
}

export async function demoAccept(input: Acceptance) {
  const saved = await accounts();
  const id = await AsyncStorage.getItem(sessionKey);
  const account = saved.find(a => a.profile.id === id);
  if (!account) throw new Error('Please sign in again.');
  const previous = account.profile.agreement;
  const next = acceptance(input);
  if (previous?.version === next.version && previous.accepted) return account.profile;
  if (previous) account.history = [...(account.history ?? []), previous];
  account.profile.agreement = next;
  await AsyncStorage.setItem(accountsKey, JSON.stringify(saved));
  return account.profile;
}

export async function demoLogin(input: SignIn | SignUp) {
  const saved = await accounts();
  let profile: Profile;
  if ('identifier' in input) {
    const key = input.identifier.toLowerCase();
    const match = saved.find(({ profile: p }) => p.email.toLowerCase() === key || p.username.toLowerCase() === key);
    if (!match || match.verifier !== await verifier(input.password, match.profile.id)) {
      throw new Error('Incorrect email, username or password.');
    }
    profile = match.profile;
  } else {
    const { password, ...details } = input;
    if (saved.some(({ profile: p }) => p.email.toLowerCase() === details.email.toLowerCase() ||
      p.username.toLowerCase() === details.username.toLowerCase())) {
      throw new Error('That username or email is already in use.');
    }
    profile = { ...details, agreement: acceptance(input.agreement), id: uuid.v4(), createdAt: new Date().toISOString() };
    saved.push({ profile, verifier: await verifier(password, profile.id) });
    await AsyncStorage.setItem(accountsKey, JSON.stringify(saved));
  }
  await AsyncStorage.setItem(sessionKey, profile.id);
  return profile;
}

export async function demoRestore() {
  const active = await AsyncStorage.getItem(sessionKey);
  return (await accounts()).find(a => a.profile.id === active)?.profile ?? null;
}

export const demoSignOut = () => AsyncStorage.removeItem(sessionKey);
