import { redisClient } from '@root/redis-client';

import { refreshIssuerSectorCatalogs } from './issuer-sector-catalog';
import { parseIssuerSectorFiles } from './parsers';

jest.mock('@root/redis-client', () => ({
  redisClient: { set: jest.fn(), hget: jest.fn(), hset: jest.fn() },
}));
jest.mock('./parsers', () => ({ parseIssuerSectorFiles: jest.fn() }));

const fetchFile = jest.spyOn(globalThis, 'fetch');
const cache = jest.mocked(redisClient);
const parseFiles = jest.mocked(parseIssuerSectorFiles);

describe('scheduled issuer classification cache', () => {
  beforeEach(() => {
    jest.resetAllMocks();
    cache.set.mockResolvedValueOnce('OK').mockResolvedValueOnce(null);
  });

  afterAll(() => fetchFile.mockRestore());

  it('keeps the last valid cache when a provider throttles a download', async () => {
    fetchFile.mockImplementation(async () => new Response('rate limited', { status: 429 }));
    await refreshIssuerSectorCatalogs();
    expect(fetchFile).toHaveBeenCalledTimes(2);
    expect(parseFiles).not.toHaveBeenCalled();
    expect(cache.hset).not.toHaveBeenCalled();
    expect(cache.set).toHaveBeenCalledWith(
      expect.stringMatching(/:attempt:IWV:\d{4}-\d{2}-\d{2}$/),
      '1',
      'EX',
      129600,
      'NX',
    );
  });

  it('publishes validated catalogs and their invalidation hash together', async () => {
    fetchFile.mockImplementation(async () => new Response('issuer file'));
    cache.hget.mockResolvedValue(null);
    parseFiles.mockResolvedValue({
      asOf: '2026-01-10',
      sha256: 'content-hash',
      entries: Array.from({ length: 1000 }, (_, index) => ({
        id: `cusip:${String(index).padStart(9, '0')}`,
        name: `Company ${index}`,
        symbol: String(index),
        currencyCode: 'USD',
        sector: 'Information Technology',
      })),
    });
    await refreshIssuerSectorCatalogs();
    expect(cache.hset).toHaveBeenCalledWith(
      expect.stringMatching(/issuer-sector-catalog/),
      'IWV:data',
      expect.stringContaining('content-hash'),
      'IWV:hash',
      'content-hash',
    );
  });
});
