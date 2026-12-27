/**
 * Loot filter share codes: the squeezing (core/filter/share-code.ts has the
 * rest). zstd gets a dictionary to copy from, a set of NeverSink filters in
 * the app's looks, strictness levels and classes: nearly every filter started
 * as one of those, so its code holds little more than what was changed.
 *
 * assets/filter-share/<version>.txt.zst is that dictionary, made once by
 * scripts/build-share-dictionary.mjs. A code only opens with the dictionary
 * it was made with, so those files never change.
 */
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { constants, crc32, zstdCompress, zstdDecompress, type ZstdOptions } from 'node:zlib';
import {
  findShareCode,
  formatShareCode,
  MAX_SHARED_BYTES,
  packShared,
  SHARE_VERSION,
  ShareCodeError,
  unpackShared,
  type SharedFilter,
} from '../core/filter/share-code';

const compress = promisify(zstdCompress) as (data: Buffer, options: ZstdOptions) => Promise<Buffer>;
const decompress = promisify(zstdDecompress) as (data: Buffer, options: ZstdOptions) => Promise<Buffer>;

/** What every zstd frame starts with. Codes leave it out and carry a checksum of the text there instead. */
const ZSTD_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd]);

/** More text than any code has: a pasted file of something else is turned away unread. */
const MAX_CODE_LENGTH = 2_000_000;

export class FilterShare {
  private dictionary?: Promise<Buffer>;

  /** `folder`: the app's assets/filter-share. */
  constructor(private readonly folder: string) {}

  async encode(shared: SharedFilter): Promise<string> {
    const packed = Buffer.from(packShared(shared), 'utf8');
    if (packed.length > MAX_SHARED_BYTES) throw new ShareCodeError('This filter is too big for a share code.');
    const squeezed = await compress(packed, {
      dictionary: await this.loadDictionary(),
      params: {
        [constants.ZSTD_c_compressionLevel]: 22,
        // Wide enough to reach all of the dictionary from the end of any filter.
        [constants.ZSTD_c_windowLog]: 24,
      },
    });
    squeezed.writeUInt32LE(crc32(packed), 0);
    return formatShareCode(squeezed.toString('base64'));
  }

  /** Reads the code in a pasted text. Throws ShareCodeError, saying why, when there is none that works. */
  async decode(pasted: string): Promise<SharedFilter> {
    const code = pasted.length <= MAX_CODE_LENGTH ? findShareCode(pasted) : undefined;
    if (!code) throw new ShareCodeError('There is no share code in that. It starts with BUDDY.');
    if (code.version > SHARE_VERSION) throw new ShareCodeError('That code is from a newer PoE2 Buddy. Update the app, then paste it again.');
    if (!code.whole) throw new ShareCodeError('That code is cut short: it should end with a dash. Copy all of it.');
    const dictionary = await this.loadDictionary();
    const bytes = Buffer.from(code.base64, 'base64');
    const frame = Buffer.concat([ZSTD_MAGIC, bytes.subarray(4)]);
    const packed = await decompress(frame, { dictionary, maxOutputLength: MAX_SHARED_BYTES }).catch(() => undefined);
    // Node gives back what it got to when a frame stops early (24.23), so only the checksum tells.
    if (!packed || bytes.length < 5 || crc32(packed) !== bytes.readUInt32LE(0)) {
      throw new ShareCodeError('That code is damaged: part of it is missing or changed. Copy it again.');
    }
    return unpackShared(packed.toString('utf8'));
  }

  private loadDictionary(): Promise<Buffer> {
    this.dictionary ??= readFile(join(this.folder, `${SHARE_VERSION}.txt.zst`)).then((file) =>
      decompress(file, { params: { [constants.ZSTD_d_windowLogMax]: 27 } }),
    );
    // A failed read is tried again next time.
    this.dictionary.catch(() => (this.dictionary = undefined));
    return this.dictionary;
  }
}
