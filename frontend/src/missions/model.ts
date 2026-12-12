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
    group: mission.completed ? 'Completed' : walking ? 'In Progress' : 'Discover',
    status: walking ? 'Navigating' : status,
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

export const previewObjectives: Objective[] = [
  preview('qr-trail', 'QR trail', 'Scan the codes at three festival spots, in any order.', 'QR', 150, 'Auto-verified · QR codes',
    require('./assets/stage.jpg'), ['Find the codes at the Main Stage, the food court and the Coca-Cola stand.',
      'Scan each one with your phone camera.', 'Three different codes on your account complete the mission.']),
  preview('hidden-clue', 'Hidden clue', 'Spot the secret code in today’s festival video and enter it here.', 'CODE', 100,
    'Auto-verified · code', require('./assets/night.jpg'), ['Watch today’s festival video.',
      'Find the code hidden in it.', 'Enter it here. Each code works once per account.']),
  preview('guess-artist', 'Guess the artist', 'Listen to a short fragment and pick the artist from four options.', 'QUIZ', 100,
    'Auto-verified · quiz', require('../player/assets/beams.jpg'), ['Play the fragment.',
      'Pick one of the four artists.', 'The right answer earns the credits instantly.']),
  preview('community-vote', 'Community vote', 'Choose the moment that opens this year’s festival film.', 'VOTE', 100,
    'Auto-verified · vote', require('./assets/stage.jpg'), ['Watch the shortlisted moments.',
      'Vote for your favourite. One vote per account.', 'The festival announces the winning moment.']),
  preview('surprise-stage', 'Surprise stage', 'Listen to two fragments and vote for the artist you want to discover.', 'VOTE', 80,
    'Auto-verified · vote', require('./assets/night.jpg'), ['Play both approved fragments.',
      'Vote for the artist you want to hear more of.', 'The next day, the festival publishes an interview with the winner.']),
  preview('festival-taste', 'Taste of the festival', 'Try two products at the partner stand and vote for your favourite.', 'SPONSORED', 80,
    'Auto-verified · vote', require('./assets/trenta.jpg'), ['Taste both products at the partner stand.',
      'Vote for your favourite.', 'The partner announces the winner and sends you a voucher for it.']),
  preview('bring-friend', 'Bring a friend', 'Invite a friend. When they join your crew and finish their first mission, you both earn credits.',
    'CREW', 150, 'Auto-verified · invite', require('./assets/squad.jpg'), ['Share your invite link.',
      'Your friend joins your crew.', 'Their first completed mission unlocks the reward for both of you.']),
  preview('passport', 'Festival passport', 'Each friend discovers an artist at a different stage and adds a stamp to the crew passport.',
    'CREW', 200, 'Auto-verified · stamps', require('./assets/stand.jpg'), ['Split up across the stages.',
      'Each of you collects a stamp at a different stage.', 'Three stamps unlock tomorrow’s crew challenge.']),
];
