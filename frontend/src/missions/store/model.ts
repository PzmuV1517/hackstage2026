import type { Reward, RewardStore } from '../../../../contract/types';

export const points = (amount: number) => amount.toLocaleString('en-US') + ' pts';
export const categories = { freebie: 'Freebie', perk: 'Perk', discount: 'Discount' } as const;

const day = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Bucharest' });
export function period(item: { startsAt: string; endsAt: string }) {
  const start = day.format(new Date(item.startsAt));
  const end = day.format(new Date(Date.parse(item.endsAt) - 1));
  if (start === end) return end;
  return (start.split(' ')[1] === end.split(' ')[1] ? start.split(' ')[0] : start) + ' – ' + end;
}

export function blocked(offer: Reward, store: RewardStore) {
  const at = Date.parse(store.asOf);
  if (!offer.active) return 'Unavailable';
  if (at >= Date.parse(offer.endsAt)) return 'Expired';
  if (at < Date.parse(offer.startsAt)) return 'Coming soon';
  if (offer.claimed >= offer.perUser) return 'Already redeemed';
  if (offer.remaining <= 0) return 'Sold out';
  if (store.completed < offer.minClaims) return 'Requires ' + offer.minClaims + (offer.minClaims === 1 ? ' verified mission' : ' verified missions');
  if (store.available < offer.points) return points(offer.points - store.available) + ' more needed';
  return null;
}
