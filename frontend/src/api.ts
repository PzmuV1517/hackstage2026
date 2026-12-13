import type {
  AgreementDocument, Challenge, ChallengeList, DeviceSession, HistoricalAgreement, ProfileEdit,
  ReplayMoment, Redemption, Reward, RewardOffer, RewardStore, Voucher,
  Acceptance, ActivityBucket, Clip, ClipEdit, Dashboard, Festival, ISODate, LibraryClip, LibraryVideo, MapSnapshot, Mission, RightsRequest,
  Multicam, Performance, Profile, Session, SignIn, SignUp, User, Video, VideoCategory, VideoStatus, VisionSettings,
} from '../../contract/types';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import { shift } from './utils/time';
import { replayTime, syncFestivalClock } from './map/festivalTime';
import user from '../../contract/mocks/user.json';
import challengeList from '../../contract/mocks/challenges.json';
import challengeMock from '../../contract/mocks/challenge.json';
import festival from '../../contract/mocks/festival.json';
import performances from '../../contract/mocks/performances.json';
import snapshot from '../../contract/mocks/map.json';
import activity from '../../contract/mocks/activity.json';
import processing from '../../contract/mocks/video-processing.json';
import accepted from '../../contract/mocks/video-accepted.json';
import rejected from '../../contract/mocks/video-rejected.json';
import multicam from '../../contract/mocks/multicam.json';
import replayMoments from '../../contract/mocks/replay.json';
import missions from '../../contract/mocks/missions.json';
import rendering from '../../contract/mocks/clip-rendering.json';
import ready from '../../contract/mocks/clip-ready.json';
import dashboard from '../../contract/mocks/dashboard.json';
import videos from '../../contract/mocks/videos.json';
import visionSettings from '../../contract/mocks/vision-settings.json';

export const USE_MOCKS = __DEV__ && process.env.EXPO_PUBLIC_USE_MOCKS === 'true';
const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '') || (__DEV__ ? 'http://localhost:8000' : undefined);
const web = Platform.OS === 'web';
const sessionKey = 'crowdly.session';
let signedIn = false;
export function setAuthenticated(value: boolean) { signedIn = value; }
let onExpired: (() => void) | undefined;

export function onSessionExpired(handler: () => void) {
  onExpired = handler;
}

// Mocks open on the fixture moment; a server demo can open on a replayed moment with EXPO_PUBLIC_DEMO_TIME.
export const demoTime = USE_MOCKS ? snapshot.at : replayTime;
export const demoStart = USE_MOCKS ? activity.items[0]?.at : replayTime && shift(replayTime, -15);
export const DEMO_MODE = !!demoTime;
type List<T> = { items: T[] };
type Options = {
  signal?: AbortSignal;
  method?: 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  session?: 'start' | 'required';
  body?: FormData | Record<string, unknown>;
  query?: Record<string, string | number | undefined>;
};

export class ApiError extends Error {
  constructor(message: string, readonly status?: number, readonly code?: string) {
    super(message);
  }
}

// Only non-account development fixtures may bypass the network.
async function request<T>(path: string, fixture: T, options: Options = {}): Promise<T> {
  if (USE_MOCKS && !options.session) return fixture;
  const browse = !options.method && !signedIn && (
    ['/performances','/map','/activity','/missions','/challenges','/replay','/rewards'].includes(path) ||
    /^\/videos\/[^/]+$/.test(path) || /^\/song-plays\/[^/]+\/multicam$/.test(path));
  if (browse) path = '/public' + path;
  const sessionMode = browse || path === '/festival' ? 'start' : options.session ?? 'required';
  if (!base || (!__DEV__ && !base.startsWith('https://'))) throw new ApiError('Set EXPO_PUBLIC_API_URL to connect to the server.');
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) query.set(key, String(value));
  }
  const headers: Record<string, string> = {};
  if (web) headers['X-Crowdly-Client'] = 'web';
  if (sessionMode === 'required' && !web) {
    const saved = await SecureStore.getItemAsync(sessionKey);
    const session = saved && JSON.parse(saved);
    if (!session || session.base !== base) {
      onExpired?.();
      throw new ApiError('Please sign in again.', 401);
    }
    headers.Authorization = 'Bearer ' + session.token;
  }
  let body: FormData | string | undefined;
  if (options.body instanceof FormData) body = options.body;
  else if (options.body) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const url = base + '/api' + path + (query.toString() ? '?' + query : '');
  let response: Response;
  try {
    response = await fetch(url, { method: options.method ?? 'GET', headers, body, signal: options.signal,
      credentials: web ? 'include' : 'omit' });
  } catch {
    throw new ApiError('Could not reach Crowdly. Check your connection and server URL.');
  }
  if (response.status === 204) return undefined as T;
  if (response.status === 401 && sessionMode === 'required') onExpired?.();
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(data?.error ?? `Request failed (${response.status})`, response.status, data?.code);
  if (data === null) throw new ApiError('Invalid response from Crowdly.', response.status);
  if (path === '/missions' || path === '/public/missions') {
    syncFestivalClock(data.items, response.headers.get('date'), data.eventTime, data.frozen);
  }
  return data;
}

const id = encodeURIComponent;
function accountRequest<T>(path: string, options: Options = {}) {
  return request<T>(path, undefined as T, { session: 'required', ...options });
}

export function operations<T>(endpoint: string, query: Options['query'] = {}, body?: Record<string, unknown>, signal?: AbortSignal) {
  return accountRequest<T>('/operations/' + endpoint, { method: body ? 'POST' : undefined, query, body, signal });
}

export async function authenticate(body: SignIn | SignUp): Promise<Profile> {
  const path = 'identifier' in body ? '/sessions' : '/users';
  const result = await accountRequest<Session>(path, { method: 'POST', body, session: 'start' });
  if (!result.profile || (!web && !result.token)) throw new ApiError('Invalid session response.');
  if (!web) await SecureStore.setItemAsync(sessionKey, JSON.stringify({ base, token: result.token }));
  return result.profile;
}

export const restoreSession = () => accountRequest<Profile>('/sessions/current');
export const currentAgreement = () => accountRequest<AgreementDocument>('/agreements/current', { session: 'start' });
export const agreementHistory = () => accountRequest<List<HistoricalAgreement>>('/account/agreements');
export const requestReset = (email: string) =>
  accountRequest<void>('/auth/forgot-password', { method: 'POST', body: { email }, session: 'start' });
export const resetPassword = (token: string, password: string) =>
  accountRequest<void>('/auth/reset-password', { method: 'POST', body: { token, password }, session: 'start' });
export const editProfile = (body: ProfileEdit) => accountRequest<Profile>('/account/profile', { method: 'PATCH', body });
export const updatePassword = (currentPassword: string, password: string) =>
  accountRequest<void>('/account/change-password', { method: 'POST', body: { currentPassword, password } });
export const updateEmail = (currentPassword: string, email: string) =>
  accountRequest<void>('/account/change-email', { method: 'POST', body: { currentPassword, email } });
export const exportData = (currentPassword: string) =>
  accountRequest<Record<string, unknown>>('/account/export', { method: 'POST', body: { currentPassword } });
export const closeAccount = (currentPassword: string) =>
  accountRequest<void>('/account', { method: 'DELETE', body: { currentPassword } });
export const listSessions = () => accountRequest<List<DeviceSession>>('/auth/sessions');
export const revokeSession = (key: string) =>
  accountRequest<void>('/auth/sessions/' + id(key), { method: 'DELETE' });
export const clearNativeSession = async () => { if (!web) await SecureStore.deleteItemAsync(sessionKey); };
export const endSession = (all = false) => all
  ? accountRequest<void>('/auth/logout-all', { method: 'POST' })
  : accountRequest<void>('/sessions/current', { method: 'DELETE' });

export const getUser = (userId: string) => request<User>(`/users/${id(userId)}`, user);
export const getUserVideos = (userId: string) =>
  request<List<LibraryVideo>>(`/users/${id(userId)}/videos`, { items: [] }, { session: 'required' });
export const getUserClips = (userId: string) =>
  request<List<LibraryClip>>(`/users/${id(userId)}/clips`, { items: [] }, { session: 'required' });
export const shareReplay = (video: string, visible: boolean) =>
  accountRequest<{ public: boolean }>('/videos/' + id(video) + '/sharing', { method: 'PUT', body: { public: visible } });
export const submitRecording = (video: string, mission: string) =>
  accountRequest<Video>('/videos/' + id(video) + '/mission', { method: 'POST', body: { mission } });
export const deleteMedia = (kind: 'videos' | 'clips', mediaId: string) =>
  request(`/${kind}/${id(mediaId)}`, undefined, { method: 'DELETE', session: 'required' });
export async function acceptAgreement(body: Acceptance) {
  return request<Profile | null>('/sessions/current/agreement', null, { method: 'POST', session: 'required', body });
}
export async function requestReview(kind: RightsRequest) {
  return request('/rights-requests', undefined, { method: 'POST', session: 'required', body: { kind } });
}
export const getFestival = () => request('/festival', festival as Festival);
export const getPerformances = () => request<List<Performance>>('/performances', performances);
export const getMap = (at: ISODate, windowS = 300, signal?: AbortSignal) =>
  request<MapSnapshot>('/map', snapshot, { query: { at, windowS }, signal });
export const getActivity = (from: ISODate, to: ISODate, bucketS = 60, signal?: AbortSignal) =>
  request<List<ActivityBucket>>('/activity', activity, { query: { from, to, bucketS }, signal });

export function uploadVideo(file: Blob | { uri: string; name: string; type: string }, missionId?: string, category?: VideoCategory) {
  const body = new FormData();
  // React Native accepts a file descriptor in place of a browser File.
  body.append('file', file as Blob);
  if (missionId) body.append('missionId', missionId);
  if (category) body.append('category', category);
  return request('/videos', processing as Video, { method: 'POST', session: 'required', body });
}

export const getVideo = (videoId: string) =>
  request(`/videos/${id(videoId)}`, (videoId === rejected.id ? rejected : videoId === processing.id ? processing : accepted) as Video);
export const getMulticam = (songPlayId: string) =>
  request<Multicam>(`/song-plays/${id(songPlayId)}/multicam`, multicam);
export function getMissions(_userId: string, signal?: AbortSignal) {
  return request<List<Mission>>('/missions', missions, { signal });
}
export const createClip = (songPlayId: string, edit?: ClipEdit) =>
  request('/clips', rendering as Clip, { method: 'POST', session: 'required', body: { songPlayId, edit } });
export const getClip = (clipId: string) => request(`/clips/${id(clipId)}`, ready as Clip, { session: 'required' });
export const getDashboard = () => request<Dashboard>('/dashboard', dashboard);
export const getVideos = (filters: { status?: VideoStatus; songPlayId?: string; limit?: number } = {}) =>
  request('/videos', videos as List<Video>, { query: { limit: 50, ...filters } });
export const moderateVideo = (videoId: string, status: 'accepted' | 'rejected') =>
  request(`/videos/${id(videoId)}`, (status === 'accepted' ? accepted : rejected) as Video,
    { method: 'PATCH', body: { status } });
export const getVisionSettings = () => request<VisionSettings>('/vision-settings', visionSettings);
export const saveVisionSettings = (prompt: string) =>
  request<VisionSettings>('/vision-settings', visionSettings, { method: 'PUT', body: { prompt } });

export const getChallenges = (signal?: AbortSignal) =>
  request('/challenges', challengeList as ChallengeList, { session: 'required', signal });

// The single response fixture is for cola. Keep the requested identity in offline previews.
function previewClaim(challengeId: string, status: 'accepted' | 'checking'): Challenge {
  const item = challengeList.items.find(value => value.id === challengeId);
  if (!item) throw new ApiError('Mission unavailable.');
  return { ...item, claim: { ...challengeMock.claim, status } } as Challenge;
}

export const acceptChallenge = (challengeId: string) =>
  request(`/challenges/${id(challengeId)}/accept`, USE_MOCKS ? previewClaim(challengeId, 'accepted') : challengeMock as Challenge,
    { method: 'POST', session: 'required' });
export function claimChallenge(challengeId: string, clip?: Blob | { uri: string; name: string; type: string }) {
  if (USE_MOCKS) return Promise.resolve(previewClaim(challengeId, 'checking'));
  const body = new FormData();
  if (clip) body.append('file', clip as Blob); // TikTok only shares the cover: the posted clip is what gets judged
  return request(`/challenges/${id(challengeId)}/claim`, challengeMock as Challenge, { method: 'POST', session: 'required', body });
}
export const connectTikTok = () =>
  request<{ url: string }>('/tiktok/connect', { url: 'https://www.tiktok.com' }, { method: 'POST', session: 'required' });
export const disconnectTikTok = () => request<void>('/tiktok', undefined, { method: 'DELETE', session: 'required' });
export const scanChallenge = (challengeId: string, code: string) =>
  request(`/challenges/${id(challengeId)}/scan`, challengeMock as Challenge, { method: 'POST', session: 'required', body: { code } });
export const getReplay = () => request('/replay', replayMoments as { items: ReplayMoment[] });

// Only the signed-in server can issue or validate a voucher. Offline previews live separately.
async function rewards<T>(path: string, options: Options = {}): Promise<T> {
  if (USE_MOCKS) throw new ApiError('A server account is required for this action.');
  const data = await request<T | null>('/rewards' + path, null, { ...options, session: 'required' });
  if (!data) throw new ApiError('Missing Store response.');
  return data;
}

export const getRewardStore = (signal?: AbortSignal) => rewards<RewardStore>('', { signal });
export const redeemReward = (rewardId: string, body: Redemption) =>
  rewards<{ voucherId: string }>(`/${id(rewardId)}/redeem`, { method: 'POST', body });
export const getManagedRewards = () => rewards<List<Reward>>('/manage');
export const saveReward = (offer: RewardOffer, current?: Reward) => current
  ? rewards<{ id: string }>('/manage/' + id(current.id), { method: 'PUT', body: { ...offer, revision: current.revision } })
  : rewards<{ id: string }>('/manage', { method: 'POST', body: { ...offer } });
export const inspectVoucher = (code: string) =>
  rewards<Omit<Voucher, 'code'>>('/inspect', { method: 'POST', body: { code } });
export const consumeVoucher = (code: string) =>
  rewards<{ id: string }>('/use', { method: 'POST', body: { code } });
