/**
 * LP-181: a video chosen from the library goes up without the place it was filmed. iPhones keep
 * the location in the MP4/QuickTime `moov` box (`meta` with ISO 6709 keys, `udta/©xyz`), Android
 * phones in `udta/©xyz`. Photos lose theirs by being re-drawn on the device; a video is not
 * re-encoded, so instead every `udta` and `meta` box inside `moov` (and inside its tracks) is
 * renamed `free`: same size, so no offset in the file moves, and every player skips a `free` box.
 * Recorded-in-app videos (MediaRecorder) carry no location; WebM is left as it is. Pure, tested.
 */
const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'edts']);
const PRIVATE = new Set(['udta', 'meta']);

function type(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3]);
}

/** Renames private boxes within `[start, end)`; returns how many were renamed. */
function scrub(bytes: Uint8Array, view: DataView, start: number, end: number, inside: boolean): number {
  let renamed = 0;
  let at = start;
  while (at + 8 <= end) {
    let size = view.getUint32(at);
    let header = 8;
    if (size === 1) {
      if (at + 16 > end) break;
      const high = view.getUint32(at + 8);
      const low = view.getUint32(at + 12);
      size = high * 2 ** 32 + low;
      header = 16;
    } else if (size === 0) {
      size = end - at;
    }
    if (size < header || at + size > end) break;
    const name = type(bytes, at + 4);
    if (inside && PRIVATE.has(name)) {
      bytes.set([0x66, 0x72, 0x65, 0x65], at + 4); // "free"
      renamed++;
    } else if (name === 'moov' || (inside && CONTAINERS.has(name))) {
      renamed += scrub(bytes, view, at + header, at + size, true);
    }
    at += size;
  }
  return renamed;
}

/** The video's bytes with its location and metadata boxes made inert (MP4 and QuickTime). */
export function stripVideoLocation(buffer: ArrayBuffer): { buffer: ArrayBuffer; renamed: number } {
  const bytes = new Uint8Array(buffer);
  const renamed = scrub(bytes, new DataView(buffer), 0, bytes.length, false);
  return { buffer, renamed };
}

/** A library video, ready to upload without where it was filmed. */
export async function videoWithoutLocation(file: Blob): Promise<Blob> {
  const kind = file.type.split(';')[0];
  if (kind !== 'video/mp4' && kind !== 'video/quicktime') return file;
  const { buffer } = stripVideoLocation(await file.arrayBuffer());
  return new Blob([buffer], { type: kind });
}
