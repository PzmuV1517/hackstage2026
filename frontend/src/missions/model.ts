import type { ImageSourcePropType } from 'react-native';
import type { Challenge, ClaimStatus } from '../../../contract/types';
import type { MissionItem } from './useMissions';

export const filters = ['Discover', 'In Progress', 'In Review', 'Completed'] as const;
type Filter = typeof filters[number];
type Presentation = {
  key: string;
  title: string;
  description: string;
  image: ImageSourcePropType;
  group: Filter;
  status: string;
  action: string;
};

export type Objective = Presentation & (
  | { kind: 'location'; site: MissionItem }
  | { kind: 'tiktok'; challenge: Challenge }
  | { kind: 'preview'; badge: string; reward: number; where: string; steps: string[] }
);

const states: Record<ClaimStatus, Pick<Presentation, 'group' | 'status' | 'action'>> = {
  accepted: { group: 'In Progress', status: 'Accepted', action: 'Continue mission' },
  checking: { group: 'In Review', status: 'Checking', action: 'View verification' },
  passed: { group: 'Completed', status: 'Verified', action: 'View result' },
  failed: { group: 'In Progress', status: 'Failed', action: 'Retry verification' },
  not_found: { group: 'In Progress', status: 'Post not found', action: 'Retry verification' },
};

// Artwork only. A matching photo or title never links two different API records.
const covers = new Map<string, ImageSourcePropType>([
  ['cola', require('./assets/stand.jpg')],
  ['trenta', require('./assets/trenta.jpg')],
  ['squad', require('./assets/squad.jpg')],
  ['side', require('../player/assets/beams.jpg')],
  ['drop', require('./assets/stage.jpg')],
]);

export function socialObjective(challenge: Challenge): Objective {
  const { id, title, description, claim } = challenge;
  return {
    key: 'tiktok:' + id, kind: 'tiktok', challenge, title, description,
    image: covers.get(id) ?? require('./assets/night.jpg'),
    ...(claim ? states[claim.status] : { group: 'Discover', status: 'Available',
      action: challenge.kind === 'qr' ? 'Scan QR code' : 'Accept mission' }),
  };
}

export function localObjective(site: MissionItem, active?: string): Objective {
  const { mission, description, image, status } = site;
  const walking = status === 'Available' && mission.id === active;
  return {
    key: 'location:' + mission.id, kind: 'location', site, title: mission.title, description, image,
    group: mission.completed ? 'Completed' : mission.review === 'pending' ? 'In Review' : walking ? 'In Progress' : 'Discover',
    status: mission.review === 'pending' ? 'In review' : mission.review === 'rejected' ? 'Try again' : walking ? 'Navigating' : status,
    action: mission.completed ? 'View result' : walking ? 'Continue mission' : 'View mission',
  };
}

export function paramsFor(item: Objective) {
  return item.kind === 'location' ? { missionId: item.site.mission.id } :
    item.kind === 'preview' ? { previewId: item.key.slice('preview:'.length) } : { challengeId: item.challenge.id };
}

export const canSubmit = (claim: Challenge['claim']) =>
  claim?.status === 'accepted' || claim?.status === 'failed' || claim?.status === 'not_found';

export const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.';

// Display only: auto-validated missions from the organizer pitch (crowdly-final.pdf, pages 2-3). No backend, no actions.
const preview = (id: string, title: string, description: string, badge: string, reward: number, where: string,
  image: ImageSourcePropType, steps: string[]): Objective => ({
  key: 'preview:' + id, kind: 'preview', title, description, badge, reward, where, steps, image,
  group: 'Discover', status: 'Coming soon', action: 'Coming soon',
});

// "Insert random artist": a different lineup name each time the app loads.
const lineup = ['Yeat', 'Ski Mask The Slump God', 'Don Toliver'];
const artist = lineup[Math.floor(Math.random() * lineup.length)];

export const previewObjectives: Objective[] = [
  preview('fav-artists', 'Select your favourite artists', 'Pick the artists you can’t miss. We’ll tailor your missions and alerts to them.',
    'BEFORE', 50, 'Before the festival', require('./assets/stage.jpg'), ['Open the lineup.',
      'Pick your favourite artists.', 'Your missions and set alerts follow your picks.']),
  preview('follow-artist', `Follow ${artist} on Instagram`, `Follow ${artist} on Instagram before the festival.`, 'BEFORE', 50,
    'Before the festival', require('./assets/night.jpg'), [`Open ${artist}’s Instagram from the app.`, 'Follow the account.',
      'Come back here to collect your credits.']),
  preview('invite-friends', 'Invite friends', 'Invite your friends. When they join and finish their first mission, you both earn credits.',
    'CREW', 150, 'Before the festival', require('./assets/squad.jpg'), ['Share your invite link.',
      'Your friends join Crowdly.', 'Their first completed mission unlocks credits for both of you.']),
  preview('bumper-cars', 'Try out the Takis bumper cars', 'Take a ride on the Takis bumper cars.', 'SPONSORED', 100,
    'At the festival', require('../player/assets/beams.jpg'), ['Find the Takis bumper cars.', 'Take a ride.',
      'Collect your credits at the ride.']),
  preview('ferris-wheel', 'Photo from the top of the Ferris wheel', 'Take a photo of the festival from the top of the Ferris wheel.',
    'AT THE FESTIVAL', 100, 'At the festival', require('./assets/stage.jpg'), ['Ride the Ferris wheel.',
      'Snap the festival from the top.', 'Share it to earn your credits.']),
  preview('rate-set', `Rate ${artist}’s set`, `Tell us how ${artist}’s set was.`, 'AFTER', 50, 'After the festival',
    require('./assets/night.jpg'), [`Watch ${artist}’s set.`, 'Rate it from 1 to 5 stars.', 'Your rating shapes next year’s lineup.']),
];
