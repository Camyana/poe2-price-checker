import { describe, expect, it } from 'vitest';
import { TradeApi, TradeApiError } from '../src/core/trade/trade-api';

describe('TradeApi', () => {
  it('gives up on a request that never answers', async () => {
    const hanging: typeof fetch = (_url, init) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason));
      });
    const api = new TradeApi({ userAgent: 'test', fetchImpl: hanging, timeoutMs: 50 });
    await expect(api.leagues()).rejects.toThrow(TradeApiError);
    await expect(api.leagues()).rejects.toThrow(/didn't answer/);
  });

  it('reports network errors clearly', async () => {
    const broken: typeof fetch = async () => {
      throw new TypeError('fetch failed');
    };
    const api = new TradeApi({ userAgent: 'test', fetchImpl: broken });
    await expect(api.stats()).rejects.toThrow(/Couldn't reach the trade site/);
  });
});
