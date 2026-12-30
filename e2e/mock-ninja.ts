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

/**
 * poe.ninja's unique armour prices (uncorrupted, in div) on Dec 18 2026, for
 * the designer's unique tiers; other unique lists are empty.
 */
export const UNIQUE_ARMOURS = [
  { name: 'Pragmatism', baseType: 'Maji Platemail', primaryValue: 49, listingCount: 228 },
  { name: 'The Fallen Formation', baseType: 'Lamellar Mail', primaryValue: 30, listingCount: 249 },
  { name: "Alpha's Howl", baseType: 'Plumed Cap', primaryValue: 0.729, listingCount: 1979 },
  { name: "Cospri's Will", baseType: 'Assassin Garb', primaryValue: 0.0155, listingCount: 2676 },
  { name: "Painter's Servant", baseType: 'Torn Gloves', primaryValue: 0.00398, listingCount: 7610 },
  { name: "Cospri's Will", baseType: 'Assassin Garb', primaryValue: 3, listingCount: 12, corrupted: true },
];

export interface UniqueLine {
  name: string;
  baseType: string;
  primaryValue: number;
  listingCount: number;
  corrupted?: boolean;
}

/**
 * poe.ninja's Currency Exchange overview, one type per request, from a real
 * snapshot; `more` is added to it. `uniques` are the unique lists by type.
 */
export async function startNinja(more: Snapshot['types'] = {}, uniques: Record<string, UniqueLine[]> = { UniqueArmours: UNIQUE_ARMOURS }): Promise<{ url: string; requests: string[]; close(): Promise<void> }> {
  const snapshot = JSON.parse(readFileSync(join(root, 'test/fixtures/ninja-exchange.json'), 'utf8')) as Snapshot;
  const requests: string[] = [];
  const slug = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const server: Server = createServer((req, res) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    if (url.pathname === '/poe2/api/economy/stash/current/item/overview') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ lines: uniques[url.searchParams.get('type') ?? ''] ?? [] }));
      return;
    }
    if (url.pathname !== '/poe2/api/economy/exchange/current/overview') {
      res.writeHead(404).end();
      return;
    }
    const type = url.searchParams.get('type') ?? '';
    requests.push(type);
    const rows = [...(snapshot.types[type] ?? []), ...(more[type] ?? [])];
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
