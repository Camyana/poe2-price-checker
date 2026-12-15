import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';

const root = join(__dirname, '..');

interface Snapshot {
  primary: string;
  rates: Record<string, number>;
  types: Record<string, [string, number, number][]>;
}

/** poe.ninja's Currency Exchange overview, one type per request, from a real snapshot. */
export async function startNinja(): Promise<{ url: string; requests: string[]; close(): Promise<void> }> {
  const snapshot = JSON.parse(readFileSync(join(root, 'test/fixtures/ninja-exchange.json'), 'utf8')) as Snapshot;
  const requests: string[] = [];
  const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname !== '/poe2/api/economy/exchange/current/overview') {
      res.writeHead(404).end();
      return;
    }
    const type = url.searchParams.get('type') ?? '';
    requests.push(type);
    const rows = snapshot.types[type] ?? [];
    const id = (name: string) => (name === 'Divine Orb' ? 'divine' : name === 'Exalted Orb' ? 'exalted' : name === 'Chaos Orb' ? 'chaos' : slug(name));
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(
      JSON.stringify({
        core: { primary: snapshot.primary, rates: snapshot.rates, items: [] },
        lines: rows.map(([name, value, volume]) => ({ id: id(name), primaryValue: value, volumePrimaryValue: volume })),
        items: rows.map(([name]) => ({ id: id(name), name })),
      }),
    );
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address() as AddressInfo;
  return { url: `http://127.0.0.1:${port}`, requests, close: () => new Promise((r) => server.close(() => r())) };
}
