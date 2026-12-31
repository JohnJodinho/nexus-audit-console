import { describe, expect, it } from 'vitest';
import { crawlSectionPath, getCrawlRouteContext } from './routes';

describe('crawl routes', () => {
  it('preserves encoded crawl IDs and sections', () => {
    expect(crawlSectionPath('crawl/one', 'exports')).toBe('/crawls/crawl%2Fone/exports');
    expect(getCrawlRouteContext('/crawls/crawl%2Fone/exports')).toEqual({ crawlId: 'crawl/one', section: 'exports' });
  });

  it('does not treat unrelated paths as crawl sections', () => {
    expect(getCrawlRouteContext('/crawls/new')).toBeNull();
    expect(getCrawlRouteContext('/crawls/abc/unknown')).toBeNull();
  });

  it('recognises the query layer sections', () => {
    expect(getCrawlRouteContext('/crawls/abc/ask')).toEqual({ crawlId: 'abc', section: 'ask' });
    expect(getCrawlRouteContext('/crawls/abc/retrieve')).toEqual({ crawlId: 'abc', section: 'retrieve' });
    expect(getCrawlRouteContext('/crawls/abc/entities')).toEqual({ crawlId: 'abc', section: 'entities' });
    expect(crawlSectionPath('abc', 'ask')).toBe('/crawls/abc/ask');
    expect(crawlSectionPath('abc', 'entities')).toBe('/crawls/abc/entities');
  });
});
