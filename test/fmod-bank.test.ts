import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractAlertSounds, parseFsbBank, vorbisSampleToOgg, VORBIS_SETUPS } from '../src/core/filter';

const CRC = 2767611644;

/** Builds a tiny FSB5 bank (inside a fake RIFF wrapper) holding fake Vorbis packets. */
function fakeBank(samples: { name: string; packets: number[][]; length: number }[]): Uint8Array {
  const datas = samples.map((s) => {
    const bytes: number[] = [];
    for (const p of s.packets) bytes.push(p.length & 255, p.length >> 8, ...p);
    while (bytes.length % 16) bytes.push(0);
    return bytes;
  });
  const headers: number[] = [];
  let offset = 0;
  samples.forEach((s, i) => {
    const lo = 1 | (8 << 1) | (1 << 5) | ((offset / 16) << 6); // more chunks, 44.1 kHz, stereo
    const hi = (s.length << 2) >>> 0;
    headers.push(...u32(lo), ...u32(hi));
    headers.push(...u32(0 | (8 << 1) | (11 << 25)), ...u32(CRC), ...u32(0)); // VORBISDATA chunk, 8 bytes
    offset += datas[i]!.length;
  });
  const nameBytes: number[] = [];
  const nameOffsets: number[] = [];
  const tableSize = 4 * samples.length;
  for (const s of samples) {
    nameOffsets.push(tableSize + nameBytes.length);
    nameBytes.push(...[...s.name].map((c) => c.charCodeAt(0)), 0);
  }
  const names = [...nameOffsets.flatMap(u32), ...nameBytes];
  const data = datas.flat();
  const header = [
    ...[...'FSB5'].map((c) => c.charCodeAt(0)), ...u32(1), ...u32(samples.length), ...u32(headers.length),
    ...u32(names.length), ...u32(data.length), ...u32(15), ...new Array(32).fill(0),
  ];
  return new Uint8Array([...[...'RIFF....FEV '].map((c) => c.charCodeAt(0)), ...header, ...headers, ...names, ...data]);
}

function u32(n: number): number[] {
  return [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];
}

interface Page { flags: number; granule: number; seq: number; packets: Uint8Array[]; crcOk: boolean }

/** Splits an Ogg stream into pages and checks every page CRC. */
function readOgg(ogg: Uint8Array): Page[] {
  const pages: Page[] = [];
  const view = new DataView(ogg.buffer, ogg.byteOffset);
  for (let p = 0; p < ogg.length; ) {
    expect(String.fromCharCode(...ogg.subarray(p, p + 4))).toBe('OggS');
    const segments = ogg[p + 26]!;
    const lacing = [...ogg.subarray(p + 27, p + 27 + segments)];
    const bodyLength = lacing.reduce((a, b) => a + b, 0);
    const page = ogg.slice(p, p + 27 + segments + bodyLength);
    const stored = new DataView(page.buffer).getUint32(22, true);
    page.fill(0, 22, 26);
    const packets: Uint8Array[] = [];
    let o = p + 27 + segments;
    let size = 0;
    for (const l of lacing) {
      size += l;
      if (l < 255) {
        packets.push(ogg.subarray(o, o + size));
        o += size;
        size = 0;
      }
    }
    pages.push({ flags: ogg[p + 5]!, granule: view.getUint32(p + 6, true), seq: view.getUint32(p + 18, true), packets, crcOk: crc(page) === stored });
    p += 27 + segments + bodyLength;
  }
  return pages;
}

function crc(data: Uint8Array): number {
  let c = 0;
  for (const byte of data) {
    c ^= byte << 24;
    for (let j = 0; j < 8; j++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1;
    c >>>= 0;
  }
  return c;
}

describe('FMOD bank sounds', () => {
  const long = [0b10, 1, 2, 3]; // mode 1 = long block (2048)
  const short = [0b00, 4, 5]; // mode 0 = short block (256)
  const bank = fakeBank([
    { name: 'ItemFilter_1', packets: [short], length: 10 },
    { name: 'AlertSound_02', packets: [long, long, short, long, new Array(300).fill(2)], length: 2500 },
  ]);

  it('reads sample names, formats and data', () => {
    const parsed = parseFsbBank(bank);
    expect(parsed.mode).toBe(15);
    expect(parsed.samples.map((s) => [s.name, s.channels, s.rate, s.length, s.vorbisCrc])).toEqual([
      ['ItemFilter_1', 2, 44100, 10, CRC],
      ['AlertSound_02', 2, 44100, 2500, CRC],
    ]);
    expect([...parsed.samples[0]!.data.subarray(0, 5)]).toEqual([3, 0, 0, 4, 5]);
  });

  it('rebuilds a valid Ogg Vorbis stream with headers and granule positions', () => {
    const ogg = vorbisSampleToOgg(parseFsbBank(bank).samples[1]!);
    const pages = readOgg(ogg);
    expect(pages.every((p) => p.crcOk)).toBe(true);
    expect(pages.map((p) => p.seq)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(pages[0]!.flags).toBe(2);
    expect(pages.at(-1)!.flags).toBe(4);

    const [id] = pages[0]!.packets;
    expect(String.fromCharCode(...id!.subarray(1, 7))).toBe('vorbis');
    expect(id![11]).toBe(2);
    expect(new DataView(id!.buffer, id!.byteOffset).getUint32(12, true)).toBe(44100);
    expect(id![28]).toBe(8 | (11 << 4)); // 256 and 2048 sample blocks

    const [comment, setup] = pages[1]!.packets;
    expect(comment![0]).toBe(3);
    expect(Buffer.from(setup!).toString('base64')).toBe(VORBIS_SETUPS[CRC]!.setup);

    // 0, then (prev + cur) / 4: long+long=1024, long+short=576, short+long=576, then trimmed to 2500.
    expect(pages.slice(2).map((p) => p.granule)).toEqual([0, 1024, 1600, 2176, 2500]);
    expect(pages.at(-1)!.packets[0]!.length).toBe(300);
  });

  it('extracts only the numbered alert sounds', () => {
    expect([...extractAlertSounds(bank).keys()]).toEqual(['2']);
  });

  const realBank = process.env.POE2_FILTER_BANK;
  it.runIf(realBank && existsSync(realBank))('extracts all 16 alert sounds from the real game bank', () => {
    const sounds = extractAlertSounds(new Uint8Array(readFileSync(realBank!)));
    expect([...sounds.keys()].map(Number).sort((a, b) => a - b)).toEqual([...Array(16)].map((_, i) => i + 1));
    for (const ogg of sounds.values()) expect(readOgg(ogg).every((p) => p.crcOk)).toBe(true);
  });
});
