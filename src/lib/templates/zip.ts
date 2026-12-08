// A .docx and a .xlsx are both ZIP archives of XML. To fill a template in
// place we change one or two of those XML parts and leave every other byte
// of the file exactly as the author saved it — styles, fonts, headers,
// numbering, images, the lot.
//
// Entries we do not touch are copied across still compressed, so they come
// out bit-identical. The ones we rewrite are stored uncompressed: that costs
// a little size and saves pulling in a deflate implementation, and Word and
// Excel read both kinds without noticing.

export type ZipEntry = {
  name: string;
  /** The entry's bytes exactly as they sit in the source file. */
  raw: Uint8Array;
  method: number;
  crc: number;
  uncompressedSize: number;
  /** Bit 11 of the general purpose flags: the name is UTF-8. */
  utf8Name: boolean;
};

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_DIRECTORY = 0x06054b50;
const STORED = 0;
const DEFLATED = 8;

let crcTable: Uint32Array | null = null;

function crc32(bytes: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[i] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) crc = crcTable[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function findEndOfDirectory(view: DataView, bytes: Uint8Array): number {
  // The comment field can be up to 64KB, so the record is searched for from
  // the end rather than assumed to be the last 22 bytes.
  const earliest = Math.max(0, bytes.length - 22 - 0xffff);
  for (let i = bytes.length - 22; i >= earliest; i--) {
    if (view.getUint32(i, true) === END_OF_DIRECTORY) return i;
  }
  throw new Error("Not a readable Office file: no zip directory found.");
}

export function readZip(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const end = findEndOfDirectory(view, bytes);
  const count = view.getUint16(end + 10, true);
  let offset = view.getUint32(end + 16, true);

  const entries: ZipEntry[] = [];
  for (let i = 0; i < count; i++) {
    if (view.getUint32(offset, true) !== CENTRAL_HEADER) {
      throw new Error("Not a readable Office file: the zip directory is damaged.");
    }
    const flags = view.getUint16(offset + 8, true);
    const method = view.getUint16(offset + 10, true);
    const crc = view.getUint32(offset + 16, true);
    const compressedSize = view.getUint32(offset + 20, true);
    const uncompressedSize = view.getUint32(offset + 24, true);
    const nameLength = view.getUint16(offset + 28, true);
    const extraLength = view.getUint16(offset + 30, true);
    const commentLength = view.getUint16(offset + 32, true);
    const localOffset = view.getUint32(offset + 42, true);
    const name = new TextDecoder().decode(bytes.subarray(offset + 46, offset + 46 + nameLength));

    if (view.getUint32(localOffset, true) !== LOCAL_HEADER) {
      throw new Error(`Not a readable Office file: ${name} is not where the directory says.`);
    }
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;

    entries.push({
      name,
      raw: bytes.subarray(dataStart, dataStart + compressedSize),
      method,
      crc,
      uncompressedSize,
      utf8Name: (flags & 0x800) !== 0,
    });
    offset += 46 + nameLength + extraLength + commentLength;
  }
  return entries;
}

export async function readEntryText(entry: ZipEntry): Promise<string> {
  if (entry.method === STORED) return new TextDecoder().decode(entry.raw);
  if (entry.method !== DEFLATED) {
    throw new Error(`Not a readable Office file: ${entry.name} uses an unsupported compression.`);
  }
  // Copied because a Blob over a subarray of a larger buffer can read past it.
  const copy = new Uint8Array(entry.raw);
  const stream = new Blob([copy]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
  return await new Response(stream).text();
}

/**
 * Rebuilds the archive with the named parts replaced. Everything absent from
 * `replacements` keeps its original compressed bytes.
 */
export function writeZip(entries: ZipEntry[], replacements: Record<string, string>): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder();
  const parts: Uint8Array[] = [];
  const directory: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const replacement = replacements[entry.name];
    const replaced = replacement !== undefined;
    const data = replaced ? encoder.encode(replacement) : entry.raw;
    const method = replaced ? STORED : entry.method;
    const crc = replaced ? crc32(data) : entry.crc;
    const uncompressedSize = replaced ? data.length : entry.uncompressedSize;
    const name = encoder.encode(entry.name);

    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, LOCAL_HEADER, true);
    localView.setUint16(4, 20, true); // version needed
    localView.setUint16(6, entry.utf8Name ? 0x800 : 0, true);
    localView.setUint16(8, method, true);
    localView.setUint32(14, crc, true);
    localView.setUint32(18, data.length, true);
    localView.setUint32(22, uncompressedSize, true);
    localView.setUint16(26, name.length, true);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, CENTRAL_HEADER, true);
    centralView.setUint16(4, 20, true); // version made by
    centralView.setUint16(6, 20, true); // version needed
    centralView.setUint16(8, entry.utf8Name ? 0x800 : 0, true);
    centralView.setUint16(10, method, true);
    centralView.setUint32(16, crc, true);
    centralView.setUint32(20, data.length, true);
    centralView.setUint32(24, uncompressedSize, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint32(42, offset, true);
    central.set(name, 46);

    parts.push(local, data);
    directory.push(central);
    offset += local.length + data.length;
  }

  const directorySize = directory.reduce((total, d) => total + d.length, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, END_OF_DIRECTORY, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, directorySize, true);
  endView.setUint32(16, offset, true);

  const total = offset + directorySize + end.length;
  const out = new Uint8Array(new ArrayBuffer(total));
  let at = 0;
  for (const chunk of [...parts, ...directory, end]) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
}
