import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Redemption, RewardStore, Voucher } from '../../../../contract/types';
import sample from '../../../../contract/mocks/rewards.json';
import { getChallenges, USE_MOCKS } from '../../api';
import { blocked } from './model';

// Device-only previews never contain an admission code or authorize a real purchase.
const key = (owner: string) => 'crowdly.demo.store.v1.' + owner;

export async function previewStore(owner: string): Promise<RewardStore> {
  if (!USE_MOCKS) throw new Error('Offline preview disabled.');
  const [claims, saved] = await Promise.all([getChallenges(), AsyncStorage.getItem(key(owner))]);
  const vouchers: Voucher[] = saved ? JSON.parse(saved) : [];
  const spent = vouchers.reduce((sum, item) => sum + item.points, 0);
  const items = (sample as RewardStore).items.map(item => {
    const claimed = vouchers.filter(ticket => ticket.rewardId === item.id).length;
    return { ...item, claimed, remaining: item.capacity - claimed };
  });
  return { ...sample as RewardStore, earned: claims.points, completed: claims.items.filter(c => c.claim?.status === 'passed').length,
    spent, available: claims.points - spent, items, vouchers };
}

let writing = false;
export async function previewRedemption(owner: string, id: string, request: Redemption) {
  if (writing) throw new Error('A preview is already being saved.');
  writing = true;
  try {
    const store = await previewStore(owner);
    const previous = store.vouchers.find(ticket => ticket.id === request.requestId);
    if (previous?.rewardId === id) return { voucherId: previous.id };
    const reward = store.items.find(item => item.id === id);
    if (!reward || reward.claimed !== request.previousCount || reward.revision !== request.revision) {
      throw new Error('The preview changed. Refresh and try again.');
    }
    const reason = blocked(reward, store);
    if (reason) throw new Error(reason);
    const { title, location, points, conditions, startsAt, endsAt } = reward;
    const ticket: Voucher = { id: request.requestId, rewardId: id, title, location, points, conditions, startsAt, endsAt,
      status: 'active', issuedAt: store.asOf, usedAt: null, code: null };
    await AsyncStorage.setItem(key(owner), JSON.stringify([ticket, ...store.vouchers]));
    return { voucherId: ticket.id };
  } finally { writing = false; }
}

export const resetPreviews = (owner: string) => AsyncStorage.removeItem(key(owner));
