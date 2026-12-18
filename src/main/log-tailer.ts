import { open, stat } from 'node:fs/promises';

/**
 * Follows a growing text file (the game's Client.txt) by polling its size.
 * fs.watch misses appends from other processes on Windows, so polling is
 * the reliable choice; a stat every half second costs nothing.
 *
 * No Electron imports, so it runs under vitest too.
 */
export class LogTailer {
  private offset = 0;
  private partial = '';
  private timer: NodeJS.Timeout | null = null;
  private reading = false;

  constructor(
    readonly path: string,
    private readonly onLine: (line: string) => void,
    private readonly intervalMs = 500,
  ) {}

  /**
   * Starts at the current end of the file, so old history is not replayed.
   * With `fromOffset`, the lines from that byte on are read first (the
   * first one is likely cut) and start() resolves once they are all out.
   */
  async start(fromOffset?: number): Promise<void> {
    if (fromOffset !== undefined) {
      this.offset = Math.max(0, fromOffset);
      await this.poll();
    } else {
      try {
        this.offset = (await stat(this.path)).size;
      } catch {
        this.offset = 0;
      }
    }
    this.timer = setInterval(() => void this.poll(), this.intervalMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  /** Reads anything new now. Exposed for tests. */
  async poll(): Promise<void> {
    if (this.reading) return;
    this.reading = true;
    try {
      let size: number;
      try {
        size = (await stat(this.path)).size;
      } catch {
        return; // Not there yet (game not installed or log rotated): try again next tick.
      }
      if (size < this.offset) {
        // The game truncated or replaced the log.
        this.offset = 0;
        this.partial = '';
      }
      if (size === this.offset) return;
      const handle = await open(this.path, 'r');
      try {
        while (this.offset < size) {
          const length = Math.min(size - this.offset, 1 << 20);
          const buffer = Buffer.alloc(length);
          const { bytesRead } = await handle.read(buffer, 0, length, this.offset);
          if (bytesRead === 0) break;
          this.offset += bytesRead;
          this.emit(buffer.toString('utf8', 0, bytesRead));
        }
      } finally {
        await handle.close();
      }
    } finally {
      this.reading = false;
    }
  }

  private emit(chunk: string): void {
    const lines = (this.partial + chunk).split(/\r?\n/);
    this.partial = lines.pop() ?? '';
    for (const line of lines) if (line) this.onLine(line);
  }
}

/** The last `bytes` of a file as lines (the first, likely cut, line is dropped). */
export async function readLastLines(path: string, bytes = 256 * 1024): Promise<string[]> {
  const handle = await open(path, 'r');
  try {
    const { size } = await handle.stat();
    const start = Math.max(0, size - bytes);
    const buffer = Buffer.alloc(size - start);
    await handle.read(buffer, 0, buffer.length, start);
    const lines = buffer.toString('utf8').split(/\r?\n/);
    if (start > 0) lines.shift();
    return lines.filter(Boolean);
  } finally {
    await handle.close();
  }
}
