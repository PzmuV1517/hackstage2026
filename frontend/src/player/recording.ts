export type Recording = { captured?: string; gps?: string; seconds?: number };

function coordinates(lat: number, lon: number) {
  if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) return lat.toFixed(5) + ', ' + lon.toFixed(5);
}

export function nativeMetadata(tags: Record<string, unknown> | null | undefined): Recording {
  if (!tags) return {};
  const { GPSLatitude: lat, GPSLongitude: lon, DateTimeOriginal: captured } = tags;
  return {
    captured: typeof captured === 'string' ? captured : undefined,
    gps: typeof lat === 'number' && typeof lon === 'number'
      ? coordinates(tags.GPSLatitudeRef === 'S' ? -Math.abs(lat) : lat, tags.GPSLongitudeRef === 'W' ? -Math.abs(lon) : lon)
      : undefined,
  };
}

// Read the QuickTime metadata box only. File modification and encoding times are not capture times.
export async function recording(file: File): Promise<Recording> {
  const decoder = new TextDecoder();
  let pos = 0;
  for (let box = 0; box < 256 && pos + 8 <= file.size; box++) {
    const header = new DataView(await file.slice(pos, pos + 16).arrayBuffer());
    const extended = header.getUint32(0) === 1;
    const size = extended ? Number(header.getBigUint64(8)) : header.getUint32(0);
    if (size < 8 || size + pos > file.size) break;
    if (header.getUint32(4) !== 0x6d6f6f76) { pos += size; continue; } // moov
    if (size > 8 * 1024 * 1024) break;
    const bytes = new Uint8Array(await file.slice(pos + (extended ? 16 : 8), pos + size).arrayBuffer());
    const view = new DataView(bytes.buffer);
    const text = (start: number, end: number) => decoder.decode(bytes.subarray(start, end));
    const data: Recording = {};
    const keys: string[] = [];
    function scan(start: number, end: number, parent: string) {
      for (let i = start; i + 8 <= end;) {
        const next = i + view.getUint32(i);
        if (next < i + 8 || next > end) break;
        const type = text(i + 4, i + 8);
        if (parent === 'moov' && type === 'mvhd' && next >= i + 28) {
          const v1 = bytes[i + 8] === 1;
          const scale = view.getUint32(i + (v1 ? 28 : 20));
          const duration = v1 ? Number(view.getBigUint64(i + 32)) : view.getUint32(i + 24);
          if (scale && duration) data.seconds = duration / scale;
        } else if (parent === 'moov' && type === 'udta') scan(i + 8, next, type);
        else if ((parent === 'moov' || parent === 'udta') && type === 'meta') {
          scan(i + (text(i + 12, i + 16) === 'hdlr' ? 8 : 12), next, type);
        } else if (parent === 'meta' && type === 'keys') scan(i + 16, next, type);
        else if (parent === 'keys') keys.push(text(i + 8, next));
        else if (parent === 'meta' && type === 'ilst') scan(i + 8, next, type);
        else if (parent === 'ilst' && text(i + 12, i + 16) === 'data') {
          const key = keys[view.getUint32(i + 4) - 1];
          const value = text(i + 24, next);
          if (key === 'com.apple.quicktime.creationdate' && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(value)) {
            data.captured = value.slice(0, 16).replace('T', ' · ');
          }
          if (key === 'com.apple.quicktime.location.ISO6709') {
            const match = /^([+-]\d{2}\.\d+)([+-]\d{3}\.\d+)/.exec(value);
            if (match) data.gps = coordinates(Number(match[1]), Number(match[2]));
          }
        }
        i = next;
      }
    }
    scan(0, bytes.length, 'moov');
    return data;
  }
  return {};
}
