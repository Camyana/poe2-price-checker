import { VORBIS_SETUPS, type VorbisSetup } from './vorbis-setups';

/**
 * Reads sounds out of an FMOD Studio .bank (such as PoE2's
 * FMOD/Desktop/Four_ItemFilter.bank) and turns Vorbis samples back into
 * ordinary .ogg files that a browser can decode.
 *
 * FMOD stores Vorbis audio packets without the three Vorbis headers; the
 * identification and comment headers are rebuilt here and the setup header
 * comes from VORBIS_SETUPS, keyed by the CRC32 FMOD keeps with each sample.
 */
export interface FsbSample {
  name: string;
  channels: number;
  rate: number;
  /** Length in samples per channel. */
  length: number;
  /** FMOD's id for the Vorbis setup, when the bank is Vorbis. */
  vorbisCrc?: number;
  data: Uint8Array;
}

export interface FsbBank {
  /** FSB5 codec id: 15 = Vorbis, 2 = PCM16, … */
  mode: number;
  samples: FsbSample[];
}

const FREQUENCIES: Record<number, number> = {
  1: 8000, 2: 11000, 3: 11025, 4: 16000, 5: 22050, 6: 24000, 7: 32000, 8: 44100, 9: 48000,
};
export const FSB_VORBIS = 15;

export function parseFsbBank(file: Uint8Array): FsbBank {
  const start = indexOf(file, [0x46, 0x53, 0x42, 0x35]); // "FSB5"
  if (start < 0) throw new Error('No FSB5 sound data in this file.');
  const view = new DataView(file.buffer, file.byteOffset + start, file.byteLength - start);
  const u32 = (o: number) => view.getUint32(o, true);
  const version = u32(4);
  const count = u32(8);
  const headersSize = u32(12);
  const namesSize = u32(16);
  const dataSize = u32(20);
  const mode = u32(24);
  const headerSize = version === 0 ? 64 : 60;

  interface Raw extends Omit<FsbSample, 'name' | 'data'> { offset: number }
  const raws: Raw[] = [];
  let p = headerSize;
  for (let i = 0; i < count; i++) {
    const lo = u32(p);
    const hi = u32(p + 4);
    p += 8;
    let next = lo & 1;
    const raw: Raw = {
      rate: FREQUENCIES[(lo >>> 1) & 15] ?? 44100,
      channels: ((lo >>> 5) & 1) + 1,
      offset: (((lo >>> 6) | ((hi & 0x3) << 26)) >>> 0) * 16,
      length: hi >>> 2,
    };
    while (next) {
      const chunk = u32(p);
      p += 4;
      next = chunk & 1;
      const size = (chunk >>> 1) & 0xffffff;
      const type = (chunk >>> 25) & 0x7f;
      if (type === 1) raw.channels = view.getUint8(p);
      if (type === 2) raw.rate = u32(p);
      if (type === 11) raw.vorbisCrc = u32(p);
      p += size;
    }
    raws.push(raw);
  }

  const namesStart = headerSize + headersSize;
  const names = raws.map((_, i) => {
    if (!namesSize) return String(i).padStart(4, '0');
    let o = namesStart + u32(namesStart + 4 * i);
    let s = '';
    while (o < namesStart + namesSize && view.getUint8(o)) s += String.fromCharCode(view.getUint8(o++));
    return s;
  });

  const dataStart = start + namesStart + namesSize;
  const ends = [...raws.map((r) => r.offset), dataSize].sort((a, b) => a - b);
  const samples = raws.map(({ offset, ...rest }, i) => {
    const end = ends.find((e) => e > offset) ?? dataSize;
    return { ...rest, name: names[i]!, data: file.subarray(dataStart + offset, dataStart + end) };
  });
  return { mode, samples };
}

/** Rebuilds a complete .ogg file from an FMOD Vorbis sample. */
export function vorbisSampleToOgg(sample: FsbSample, setups: Record<number, VorbisSetup> = VORBIS_SETUPS): Uint8Array {
  const setup = sample.vorbisCrc !== undefined ? setups[sample.vorbisCrc] : undefined;
  if (!setup) throw new Error(`Unknown Vorbis setup ${sample.vorbisCrc} for ${sample.name}.`);

  const writer = new OggWriter(0x504f4532); // "POE2"
  writer.page([idHeader(sample.channels, sample.rate, setup.blocksizes)], 0, { bos: true });
  writer.page([commentHeader(), base64ToBytes(setup.setup)], 0);

  const packets: Uint8Array[] = [];
  const data = sample.data;
  for (let p = 0; p + 2 <= data.length; ) {
    const size = data[p]! | (data[p + 1]! << 8);
    if (!size) break;
    packets.push(data.subarray(p + 2, p + 2 + size));
    p += 2 + size;
  }

  const modeMask = (1 << setup.modeBits) - 1;
  let granule = 0;
  let prev = 0;
  packets.forEach((packet, i) => {
    const mode = (packet[0]! >> 1) & modeMask;
    const blocksize = setup.blocksizes[setup.modeBlockflags[mode] ?? 0]!;
    granule = prev ? granule + (prev + blocksize) / 4 : 0;
    prev = blocksize;
    const last = i === packets.length - 1;
    // The last page's granule position trims the decoder's padding to the real length.
    const pos = last && sample.length > 0 && sample.length < granule ? sample.length : granule;
    writer.page([packet], pos, { eos: last });
  });
  return writer.bytes();
}

function idHeader(channels: number, rate: number, [short, long]: [number, number]): Uint8Array {
  const b = new Uint8Array(30);
  const v = new DataView(b.buffer);
  b.set([1, ...ascii('vorbis')]);
  v.setUint32(7, 0, true);
  b[11] = channels;
  v.setUint32(12, rate, true);
  // Bitrates (max, nominal, min) left at 0.
  b[28] = Math.log2(short) | (Math.log2(long) << 4);
  b[29] = 1;
  return b;
}

function commentHeader(): Uint8Array {
  const vendor = ascii('poe2-price-checker');
  const b = new Uint8Array(7 + 4 + vendor.length + 4 + 1);
  const v = new DataView(b.buffer);
  b.set([3, ...ascii('vorbis')]);
  v.setUint32(7, vendor.length, true);
  b.set(vendor, 11);
  v.setUint32(11 + vendor.length, 0, true);
  b[b.length - 1] = 1;
  return b;
}

/** Minimal Ogg page writer: one call writes one page holding whole packets. */
class OggWriter {
  private readonly chunks: Uint8Array[] = [];
  private seq = 0;

  constructor(private readonly serial: number) {}

  page(packets: Uint8Array[], granule: number, flags: { bos?: boolean; eos?: boolean } = {}): void {
    const lacing: number[] = [];
    for (const p of packets) {
      for (let n = p.length; ; n -= 255) {
        lacing.push(Math.min(n, 255));
        if (n < 255) break;
      }
    }
    if (lacing.length > 255) throw new Error('Packet too large for one Ogg page.');
    const bodyLength = packets.reduce((n, p) => n + p.length, 0);
    const page = new Uint8Array(27 + lacing.length + bodyLength);
    const v = new DataView(page.buffer);
    page.set(ascii('OggS'));
    page[5] = (flags.bos ? 2 : 0) | (flags.eos ? 4 : 0);
    v.setUint32(6, granule % 2 ** 32, true);
    v.setUint32(10, Math.floor(granule / 2 ** 32), true);
    v.setUint32(14, this.serial, true);
    v.setUint32(18, this.seq++, true);
    page[26] = lacing.length;
    page.set(lacing, 27);
    let o = 27 + lacing.length;
    for (const p of packets) {
      page.set(p, o);
      o += p.length;
    }
    v.setUint32(22, oggCrc(page), true);
    this.chunks.push(page);
  }

  bytes(): Uint8Array {
    const out = new Uint8Array(this.chunks.reduce((n, c) => n + c.length, 0));
    let o = 0;
    for (const c of this.chunks) {
      out.set(c, o);
      o += c.length;
    }
    return out;
  }
}

let crcTable: Uint32Array | undefined;
function oggCrc(data: Uint8Array): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let r = i << 24;
      for (let j = 0; j < 8; j++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1;
      crcTable[i] = r >>> 0;
    }
  }
  let crc = 0;
  for (const byte of data) crc = ((crc << 8) ^ crcTable[((crc >>> 24) ^ byte) & 0xff]!) >>> 0;
  return crc;
}

function ascii(s: string): number[] {
  return [...s].map((c) => c.charCodeAt(0));
}

function base64ToBytes(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') return new Uint8Array(Buffer.from(b64, 'base64'));
  const bin = atob(b64);
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function indexOf(haystack: Uint8Array, needle: number[]): number {
  outer: for (let i = 0; i <= haystack.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (haystack[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/** The 16 built-in item filter alert sounds, as .ogg files keyed "1"…"16". */
export function extractAlertSounds(bankFile: Uint8Array): Map<string, Uint8Array> {
  const bank = parseFsbBank(bankFile);
  if (bank.mode !== FSB_VORBIS) throw new Error(`Unsupported sound format ${bank.mode} (expected Vorbis).`);
  const out = new Map<string, Uint8Array>();
  for (const s of bank.samples) {
    const m = /^AlertSound_(\d+)$/.exec(s.name);
    if (m) out.set(String(Number(m[1])), vorbisSampleToOgg(s));
  }
  return out;
}
