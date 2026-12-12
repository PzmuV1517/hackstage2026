import AsyncStorage from '@react-native-async-storage/async-storage';
import { pbkdf2Async } from '@noble/hashes/pbkdf2.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { uuid } from 'expo';
import type { Profile, SignIn, SignUp } from '../../../contract/types';

// Offline fixtures are isolated from server accounts. The random profile ID doubles as a salt.
type DemoAccount = { profile: Profile; verifier: string };
const accountsKey = 'crowdly.demo.accounts';
const sessionKey = 'crowdly.demo.active';

async function accounts(): Promise<DemoAccount[]> {
  return JSON.parse(await AsyncStorage.getItem(accountsKey) ?? '[]');
}

async function verifier(password: string, id: string) {
  return bytesToHex(await pbkdf2Async(sha256, password, id, { c: 600000 }));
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
    profile = { ...details, id: uuid.v4(), createdAt: new Date().toISOString() };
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
