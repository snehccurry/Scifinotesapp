// A recording made by the browser engine does not say how long it is. Room for the length is left in its first piece
// and filled in when the recording ends, so the file on the disk is a good one at every moment in between.
// WebM is made of elements: an id, a size, and that many bytes. See https://www.matroska.org/technical/elements.html

const SEGMENT = 0x18538067, INFO = 0x1549a966, VOID = 0xec;
/** Id (2 bytes), size (1) and the length as a number (8). */
const ROOM = 11;

/** An id keeps its marker bits, a size does not. Null when the bytes end in the middle. */
function read(b: Uint8Array, at: number, id: boolean): { value: number; size: number; unknown: boolean } | null {
  const first = b[at];
  if (!first) return null;
  const size = Math.clz32(first) - 23;
  if (at + size > b.length) return null;
  let value = id ? first : first & (0xff >> size), ones = value === 0xff >> size;
  for (let i = 1; i < size; i++) { value = value * 256 + b[at + i]; ones &&= b[at + i] === 0xff; }
  return { value, size, unknown: ones };
}
const write = (value: number, size: number) => {
  const b = new Uint8Array(size);
  for (let i = size - 1, v = value; i >= 0; i--) { b[i] = v % 256; v = Math.floor(v / 256); }
  b[0] |= 0x80 >> (size - 1);
  return b;
};

/** The first piece with empty room in it, and where that is. `at` is null when the piece looks different than expected. */
export function leaveRoom(first: Uint8Array): { bytes: Uint8Array; at: number | null } {
  let at = 0;
  while (at < first.length) {
    const id = read(first, at, true), size = id && read(first, at + id.size, false);
    if (!id || !size) break;
    const inside = at + id.size + size.size;
    if (id.value === SEGMENT) {
      if (!size.unknown) break; // a finished file: everything in it has its place
      at = inside;
    } else if (id.value === INFO) {
      const end = inside + size.value;
      if (size.unknown || end > first.length) break;
      const now = size.value + ROOM, long = write(now, now < 2 ** (7 * size.size) - 1 ? size.size : 8), pad = new Uint8Array(ROOM);
      pad.set([VOID, 0x80 | (ROOM - 2)]);
      const bytes = new Uint8Array(first.length + ROOM + long.length - size.size);
      let to = 0;
      for (const part of [first.subarray(0, at + id.size), long, first.subarray(inside, end), pad, first.subarray(end)]) { bytes.set(part, to); to += part.length; }
      return { bytes, at: at + id.size + long.length + size.value };
    } else at = inside + size.value;
  }
  return { bytes: first, at: null };
}

/** What goes into the room: how long the recording is. MediaRecorder counts in milliseconds. */
export function lengthOf(ms: number): Uint8Array {
  const b = new Uint8Array(ROOM);
  b.set([0x44, 0x89, 0x88]);
  new DataView(b.buffer).setFloat64(3, ms);
  return b;
}
