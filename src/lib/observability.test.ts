import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportClientEvent } from './observability';
import { appConfig } from '../config';

describe('reportClientEvent (Phase 3 Part B, test 11)', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('POSTs the right body to the client-events endpoint', async () => {
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 202 });
    vi.stubGlobal('fetch', fetchMock);
    await reportClientEvent('test-token', {
      event_type: 'sse_disconnect',
      crawl_id: 'crawl-123',
      duration_seconds: 12.5,
      retry_count: 2,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${appConfig.apiBaseUrl}/api/telemetry/client-events`);
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer test-token');
    expect(JSON.parse(String(init.body))).toEqual({
      event_type: 'sse_disconnect',
      crawl_id: 'crawl-123',
      duration_seconds: 12.5,
      retry_count: 2,
    });
  });

  it('swallows network errors instead of breaking the UI', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('network down'));
    vi.stubGlobal('fetch', fetchMock);
    await expect(
      reportClientEvent('test-token', { event_type: 'sse_disconnect', retry_count: 1 }),
    ).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a token', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    await reportClientEvent('', { event_type: 'sse_disconnect' });
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
