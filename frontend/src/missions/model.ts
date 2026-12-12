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
    group: mission.completed ? 'Completed' : walking ? 'In Progress' : 'Discover',
    status: walking ? 'Navigating' : status,
    action: mission.completed ? 'View result' : walking ? 'Continue mission' : 'View mission',
  };
}

export function paramsFor(item: Objective) {
  return item.kind === 'location' ? { missionId: item.site.mission.id } : { challengeId: item.challenge.id };
}

export const canSubmit = (claim: Challenge['claim']) =>
  claim?.status === 'accepted' || claim?.status === 'failed' || claim?.status === 'not_found';

export const message = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong. Please try again.';
