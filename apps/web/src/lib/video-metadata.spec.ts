import { stripVideoLocation } from './video-metadata';

/** A box: 4-byte size, 4-byte type, body. */
function box(name: string, ...children: Uint8Array[]): Uint8Array {
  const body = children.reduce((all, part) => new Uint8Array([...all, ...part]), new Uint8Array());
  const out = new Uint8Array(8 + body.length);
  new DataView(out.buffer).setUint32(0, out.length);
  out.set([...name].map((c) => c.charCodeAt(0)), 4);
  out.set(body, 8);
  return out;
}
const text = (value: string) => new Uint8Array([...value].map((c) => c.charCodeAt(0)));
const types = (bytes: Uint8Array) => {
  const found: string[] = [];
  for (let i = 0; i + 4 <= bytes.length; i++) {
    const name = String.fromCharCode(...bytes.slice(i, i + 4));
    if (['udta', 'meta', 'free', 'moov', 'mdat', 'trak'].includes(name)) found.push(name);
  }
  return found;
};

describe('LP-181: a library video loses where it was filmed', () => {
  it('renames udta and meta inside moov and its tracks to free, keeping every size and the media', () => {
    const location = box('udta', box('©xyz', text('+41.7151+044.8271/')));
    const appleMeta = box('meta', text('com.apple.quicktime.location.ISO6709'));
    const file = new Uint8Array([
      ...box('ftyp', text('qt  ')),
      ...box('moov', box('mvhd', text('header')), appleMeta, box('trak', box('tkhd', text('t')), box('udta', text('track user data'))), location),
      ...box('mdat', text('the video frames')),
    ]);
    const before = file.slice();
    const { buffer, renamed } = stripVideoLocation(file.buffer);
    const after = new Uint8Array(buffer);
    expect(renamed).toBe(3);
    expect(after.length).toBe(before.length);
    expect(types(after).filter((name) => name === 'udta' || name === 'meta')).toEqual([]);
    // The location text is still bytes in a free box, which no player reads; the frames are untouched.
    expect(String.fromCharCode(...after.slice(after.length - 16))).toBe('the video frames');
  });

  it('leaves a file with nothing private, and a broken one, alone', () => {
    const plain = new Uint8Array([...box('ftyp', text('mp42')), ...box('moov', box('mvhd', text('h'))), ...box('mdat', text('x'))]);
    expect(stripVideoLocation(plain.slice().buffer).renamed).toBe(0);
    const broken = new Uint8Array([0, 0, 0, 200, ...text('moov'), 1, 2, 3]);
    expect(() => stripVideoLocation(broken.buffer)).not.toThrow();
  });

  it('does not touch a udta at the top level (outside moov)', () => {
    const file = new Uint8Array([...box('udta', text('top')), ...box('moov', box('mvhd', text('h')))]);
    expect(stripVideoLocation(file.buffer).renamed).toBe(0);
  });
});
