import type {
  ActivityBucket, Clip, Dashboard, Festival, ISODate, MapSnapshot, Mission,
  Multicam, Performance, User, Video, VideoStatus, VisionSettings,
} from '../../contract/types';
import user from '../../contract/mocks/user.json';
import userVideos from '../../contract/mocks/user-videos.json';
import festival from '../../contract/mocks/festival.json';
import performances from '../../contract/mocks/performances.json';
import snapshot from '../../contract/mocks/map.json';
import activity from '../../contract/mocks/activity.json';
import processing from '../../contract/mocks/video-processing.json';
import accepted from '../../contract/mocks/video-accepted.json';
import rejected from '../../contract/mocks/video-rejected.json';
import multicam from '../../contract/mocks/multicam.json';
import missions from '../../contract/mocks/missions.json';
import rendering from '../../contract/mocks/clip-rendering.json';
import ready from '../../contract/mocks/clip-ready.json';
import dashboard from '../../contract/mocks/dashboard.json';
import videos from '../../contract/mocks/videos.json';
import visionSettings from '../../contract/mocks/vision-settings.json';

export const USE_MOCKS = process.env.EXPO_PUBLIC_USE_MOCKS !== 'false';
const base = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
export const currentUserId = USE_MOCKS ? user.id : process.env.EXPO_PUBLIC_USER_ID;
export const demoTime = USE_MOCKS ? snapshot.at : undefined;
export const demoStart = USE_MOCKS ? activity.items[0]?.at : undefined;
type List<T> = { items: T[] };
type Options = {
  method?: 'POST' | 'PATCH' | 'PUT';
  userId?: string;
  body?: FormData | Record<string, string>;
  query?: Record<string, string | number | undefined>;
};

export class ApiError extends Error {
  constructor(message: string, readonly status?: number) {
    super(message);
  }
}

// Fixtures are static examples. No writes persist or advance the map clock.
async function request<T>(path: string, fixture: T, options: Options = {}): Promise<T> {
  if (USE_MOCKS) return fixture;
  if (!base) throw new ApiError('Set EXPO_PUBLIC_API_URL to connect to the server.');
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(options.query ?? {})) {
    if (value !== undefined) query.set(key, String(value));
  }
  const headers: Record<string, string> = {};
  if (options.userId !== undefined) {
    if (!options.userId.trim()) throw new ApiError('A user ID is required.');
    headers['X-User-Id'] = options.userId;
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
    response = await fetch(url, { method: options.method ?? 'GET', headers, body });
  } catch {
    throw new ApiError('Could not reach Crowdly. Check your connection and server URL.');
  }
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new ApiError(data?.error ?? `Request failed (${response.status})`, response.status);
  if (data === null) throw new ApiError('Invalid response from Crowdly.', response.status);
  return data;
}

const id = encodeURIComponent;
export const createUser = (username: string) =>
  request<User>('/users', user, { method: 'POST', body: { username } });
export const getUser = (userId: string) => request<User>(`/users/${id(userId)}`, user);
export const getUserVideos = (userId: string) =>
  request(`/users/${id(userId)}/videos`, userVideos as List<Video>);
export const getFestival = () => request('/festival', festival as Festival);
export const getPerformances = () => request<List<Performance>>('/performances', performances);
export const getMap = (at: ISODate, windowS = 300) =>
  request<MapSnapshot>('/map', snapshot, { query: { at, windowS } });
export const getActivity = (from: ISODate, to: ISODate, bucketS = 60) =>
  request<List<ActivityBucket>>('/activity', activity, { query: { from, to, bucketS } });

export function uploadVideo(userId: string, file: Blob | { uri: string; name: string; type: string }, missionId?: string) {
  const body = new FormData();
  // React Native accepts a file descriptor in place of a browser File.
  body.append('file', file as Blob);
  if (missionId) body.append('missionId', missionId);
  return request('/videos', processing as Video, { method: 'POST', userId, body });
}

export const getVideo = (videoId: string) =>
  request(`/videos/${id(videoId)}`, (videoId === rejected.id ? rejected : videoId === processing.id ? processing : accepted) as Video);
export const getMulticam = (songPlayId: string) =>
  request<Multicam>(`/song-plays/${id(songPlayId)}/multicam`, multicam);
export function getMissions(userId: string) {
  return request<List<Mission>>('/missions', missions, { query: { userId } });
}
export const createClip = (userId: string, songPlayId: string) =>
  request('/clips', rendering as Clip, { method: 'POST', userId, body: { songPlayId } });
export const getClip = (clipId: string) => request(`/clips/${id(clipId)}`, ready as Clip);
export const getDashboard = () => request<Dashboard>('/dashboard', dashboard);
export const getVideos = (filters: { status?: VideoStatus; songPlayId?: string; limit?: number } = {}) =>
  request('/videos', videos as List<Video>, { query: { limit: 50, ...filters } });
export const moderateVideo = (userId: string, videoId: string, status: 'accepted' | 'rejected') =>
  request(`/videos/${id(videoId)}`, (status === 'accepted' ? accepted : rejected) as Video,
    { method: 'PATCH', userId, body: { status } });
export const getVisionSettings = () => request<VisionSettings>('/vision-settings', visionSettings);
export const saveVisionSettings = (prompt: string) =>
  request<VisionSettings>('/vision-settings', visionSettings, { method: 'PUT', body: { prompt } });
