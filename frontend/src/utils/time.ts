// The contract supplies offset timestamps, not an IANA zone. Preserve festival wall time.
export const clock = (iso: string) => iso.slice(11, 16);
export const date = (iso: string) => new Date(iso.slice(0, 10)).toLocaleDateString('en-GB', {
  timeZone: 'UTC', day: 'numeric', month: 'short',
});
export const zone = (iso: string) => 'UTC' + (iso.endsWith('Z') ? '' : iso.slice(-6));
export function shift(iso: string, minutes: number) {
  const local = new Date(iso.slice(0, 19) + 'Z');
  local.setUTCMinutes(local.getUTCMinutes() + minutes);
  return local.toISOString().slice(0, 19) + (iso.endsWith('Z') ? 'Z' : iso.slice(-6));
}
