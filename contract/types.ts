// Mirrors contract/API.md. Backend keeps matching Pydantic models.

export type ISODate = string;

export interface User {
  id: string;
  username: string;
  createdAt: ISODate;
}

export interface Profile extends User {
  email: string;
  name: string;
  birthday: string | null; // YYYY-MM-DD
  avatarUrl: string | null;
  role: 'user' | 'moderator' | 'admin';
  currentAgreementVersion: string;
  agreement: AgreementRecord | null;
}

export type AgreementDocument = {
  id: string; version: string; agreementType: 'content'; document: string; documentHash: string; effectiveAt: ISODate;
};
export type HistoricalAgreement = AgreementRecord & {
  id: string; agreementId: string | null; document: string | null; documentHash: string | null;
};
export type DeviceSession = {
  id: string; device: string; createdAt: ISODate; lastActivityAt: ISODate; expiresAt: ISODate; current: boolean;
};
export type ProfileEdit = { currentPassword: string; name?: string; username?: string; avatarUrl?: string | null };
export type Acceptance = { accepted: true; version: string };
export type AgreementRecord = { accepted: true; version: string; acceptedAt: ISODate };
export type RightsRequest = 'access' | 'correction' | 'erasure' | 'restriction' | 'content';
export type SignUp = Pick<Profile, 'email' | 'username'> & Partial<Pick<Profile, 'name' | 'birthday'>> & { password: string; agreement: Acceptance };
export type SignIn = { identifier: string; password: string; otp?: string };
export type Session = { profile: Profile; token: string | null };

export interface Festival {
  name: string;
  startsAt: ISODate;
  endsAt: ISODate;
  bounds: { north: number; south: number; east: number; west: number }; // GPS, for reference only
  stages: { id: string; name: string; x: number; y: number }[];
  places: { id: string; name: string; kind: "sponsor" | "food" | "entrance" | "vip" | "other"; x: number; y: number }[];
}

export interface SongPlay {
  id: string;
  performanceId: string;
  title: string;
  artist: string;
  startsAt: ISODate; // when it started at the festival
  durationS: number;
  audioUrl: string; // studio recording = master track
}

export interface Performance {
  id: string;
  stageId: string;
  artist: string;
  startsAt: ISODate;
  endsAt: ISODate;
  setlist: SongPlay[];
}

export interface Segment {
  songPlayId: string;
  songStartS: number; // where this segment starts in the song
  videoStartS: number; // where it starts in the video file
  durationS: number;
}

export type VideoStatus = "processing" | "accepted" | "rejected";
export type RejectReason =
  | "missing_metadata"
  | "outside_festival"
  | "not_festival"
  | "unusable"
  | "no_song_match"
  | "duplicate"
  | "moderated"
  | "processing_failed";

export const videoCategories = {
  artist_performance: "Artist & Performance",
  crowd_energy: "Crowd & Energy",
  festival_experience: "Festival Experience",
  special_moments: "Special Moments",
  personal_pov: "Personal POV",
  other: "Other",
} as const;
export type VideoCategory = keyof typeof videoCategories;

export interface Video {
  id: string;
  userId: string;
  username: string;
  status: VideoStatus;
  rejectReason: RejectReason | null;
  uploadedAt: ISODate | null;
  capturedAt: ISODate | null;
  durationS: number | null;
  url: string;
  thumbnailUrl: string | null;
  location: { x: number; y: number; source: "metadata" | "apriltag" } | null;
  segments: Segment[];
  missionId: string | null;
  category?: VideoCategory | null;
  tags: string[]; // from the vision classifier ("crowd", "night", ...); [] until it has run
}

export interface MapSnapshot {
  at: ISODate;
  windowS: number;
  videos: { videoId: string; x: number; y: number; thumbnailUrl: string | null; songPlayId: string | null }[];
}

export interface ActivityBucket {
  at: ISODate; // bucket start
  count: number; // accepted videos recorded in this bucket
}

export interface Multicam {
  songPlay: SongPlay;
  cameras: {
    videoId: string;
    username: string;
    url: string;
    x: number;
    y: number;
    songStartS: number;
    videoStartS: number;
    durationS: number;
  }[];
}

export interface Mission {
  instructions?: string;
  points?: number;
  review?: 'pending' | 'approved' | 'rejected' | null;
  id: string;
  title: string; // "Film the crowd from the Coca-Cola stand"
  x: number;
  y: number;
  radius: number; // in map units (0..1)
  startsAt: ISODate;
  endsAt: ISODate;
  completed: boolean; // for the userId in the query
}

export interface ClipEdit {
  shots: { videoId: string; songStartS: number; durationS: number }[];
  aspectRatio: "original" | "9:16" | "16:9" | "1:1";
  watermark: boolean;
}

export interface Clip {
  id: string;
  songPlayId: string;
  status: "rendering" | "ready" | "failed";
  url: string | null;
}

type Contribution = { festival: Pick<Festival, 'name' | 'startsAt'> | null };
export type LibraryVideo = Video & Contribution & { publicReplay?: boolean };
export type LibraryClip = Clip & Contribution & {
  createdAt: ISODate | null;
  thumbnailUrl: string | null;
  durationS: number | null;
  sourceCount: number | null;
};

export interface Dashboard {
  demo?: boolean;
  vision?: boolean;
  videos: { total: number; processing: number; accepted: number; rejected: number };
  rejectReasons: Record<RejectReason, number>;
  locationSources: { metadata: number; apriltag: number };
  songPlays: { songPlayId: string; title: string; artist: string; cameras: number }[];
  topMoments: { at: ISODate; count: number; songPlayId: string | null }[];
}

export interface VisionSettings {
  prompt: string; // instructions the vision classifier follows; PUT "" to restore the default
}

export type ClaimStatus = "accepted" | "checking" | "not_found" | "passed" | "failed";

export interface Challenge {
  id: string;
  kind: "tiktok" | "qr"; // qr: completed by scanning the mission's QR code (POST /api/challenges/{id}/scan)
  title: string;
  description: string;
  brand: string | null;
  hashtags: string[]; // put all of them in the TikTok caption
  points: number;
  phase: "pre" | "during" | "post"; // when to do it relative to the set: before, during, after
  claim: {
    status: ClaimStatus;
    reason: string | null; // why it failed / wasn't found, or the classifier's note
    postUrl: string | null; // the matched TikTok post
    points: number; // challenge points, once passed
    views: number;
    viewPoints: number; // points from TikTok views
  } | null; // null until accepted
}

export interface ChallengeList {
  items: Challenge[];
  points: number; // lifetime earned from passed claims, unaffected by spending
  tiktok: { connected: boolean; username: string | null };
}

export type RewardCategory = 'freebie' | 'perk' | 'discount';
export type RewardImage = 'cup' | 'food' | 'lane' | 'hoodie' | 'soda' | 'vip' | 'stage' | 'squad' | 'stand' | 'night';

export interface RewardOffer {
  title: string;
  category: RewardCategory;
  description: string;
  image: RewardImage;
  benefits: string[];
  conditions: string;
  location: string;
  points: number;
  capacity: number;
  perUser: number;
  minClaims: number;
  startsAt: ISODate;
  endsAt: ISODate;
  active: boolean;
}

export interface Reward extends RewardOffer {
  id: string;
  revision: number;
  remaining: number;
  claimed: number; // issued to the current attendee
  used: number;
}

export interface Voucher {
  id: string;
  rewardId: string;
  title: string;
  location: string;
  conditions: string;
  points: number;
  startsAt: ISODate;
  endsAt: ISODate;
  issuedAt: ISODate;
  usedAt: ISODate | null;
  status: 'active' | 'used' | 'expired';
  code: string | null; // only the owner can retrieve an active code
}

export interface RewardStore {
  role: 'attendee' | 'staff' | 'organizer';
  asOf: ISODate;
  earned: number;
  spent: number;
  available: number;
  completed: number;
  demo: boolean;
  items: Reward[];
  vouchers: Voucher[];
}

export type Redemption = { requestId: string; revision: number; previousCount: number };

// Replay moments built from uploads (GET /api/replay), newest first. No setlist needed.
export interface ReplayMoment {
  id: string; // "song:<songPlayId>" or "moment:<first video id>"
  title: string; // "Artist · Song" when synced, else the artist on that stage at that time, else the stage
  stage: string | null; // nearest stage to the videos
  startsAt: ISODate | null; // festival local time, rounded down to the minute
  endsAt: ISODate | null;
  songPlayId: string | null; // set: open the multicam player for this song
  videos: { videoId: string; username: string; capturedAt: ISODate | null; durationS: number | null; url: string; thumbnailUrl: string | null }[];
}
