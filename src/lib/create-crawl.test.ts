import { describe, expect, it } from 'vitest';
import { resolveCreateNavigation } from './create-crawl';

describe('resolveCreateNavigation', () => {
  it('navigates to the returned crawl id on a fresh create', () => {
    expect(resolveCreateNavigation({ crawl_id: 'crawl-abc', status: 'queued', message: 'created' }))
      .toEqual({ to: '/crawls/crawl-abc' });
  });

  it('navigates to the existing crawl with a notice on a duplicate create', () => {
    const result = resolveCreateNavigation({
      crawl_id: 'crawl-new',
      status: 'queued',
      message: 'duplicate',
      is_duplicate: true,
      existing_crawl_id: 'crawl-old',
    });
    expect(result).toEqual({
      to: '/crawls/crawl-old',
      state: { notice: expect.stringContaining('already exists') },
    });
  });

  it('falls back to the returned crawl id when a duplicate has no existing id', () => {
    const result = resolveCreateNavigation({
      crawl_id: 'crawl-abc',
      status: 'queued',
      message: 'duplicate',
      is_duplicate: true,
      existing_crawl_id: null,
    });
    expect(result).toEqual({ to: '/crawls/crawl-abc', state: { notice: expect.stringContaining('already exists') } });
  });

  it('reports an error when the API returns no crawl id', () => {
    const result = resolveCreateNavigation({ crawl_id: '', status: 'queued', message: 'created' });
    expect(result).toEqual({ error: expect.stringContaining('no crawl id') });
  });
});
