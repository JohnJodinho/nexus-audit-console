import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseSseFrame, resetSseDiagnostics, sseDiagnostics, startEventStream } from './sse';

describe('SSE parsing', () => {
  it('parses IDs, event names, and JSON data', () => {
    expect(parseSseFrame('id: 42\nevent: page.available\ndata: {"page_id":1}')).toEqual({
      id: '42',
      event: 'page.available',
      data: { page_id: 1 },
    });
  });

  it('rejects malformed JSON without producing an event', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseSseFrame('event: message\ndata: {invalid')).toBeUndefined();
    warn.mockRestore();
  });

  it('counts and logs malformed frames instead of silently dropping them', () => {
    resetSseDiagnostics();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(parseSseFrame('event: crawl.progress\ndata: {invalid')).toBeUndefined();
    expect(sseDiagnostics.malformedFrames).toBe(1);
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

function sseResponse(chunks: Array<Uint8Array | null>, signalAware = false) {
  let index = 0;
  return {
    ok: true,
    status: 200,
    body: {
      getReader() {
        return {
          read: (signal?: AbortSignal) => {
            const chunk = chunks[index++];
            if (chunk === null || chunk === undefined) return Promise.resolve({ done: true, value: undefined });
            if (signalAware && signal) {
              return new Promise((resolve, reject) => {
                signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')), { once: true });
                resolve({ done: false, value: chunk });
              });
            }
            return Promise.resolve({ done: false, value: chunk });
          },
        };
      },
    },
  };
}

describe('startEventStream reconnect behaviour', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('re-fetches on reconnect: onReconnect fires and the stream reconnects after a drop', async () => {
    const encoder = new TextEncoder();
    const frame = encoder.encode('id: 7\nevent: crawl.progress\ndata: {"crawl_id":"c1","progress":0.5,"pages_processed":3}\n\n');
    let calls = 0;
    const fetchMock = vi.fn().mockImplementation(() => {
      calls += 1;
      // First connection delivers one live frame then closes; every later
      // connection fails, so the retry budget is eventually exhausted.
      if (calls === 1) return Promise.resolve(sseResponse([frame, null]));
      return Promise.reject(new Error('network down'));
    });
    vi.stubGlobal('fetch', fetchMock);
    const events: unknown[] = [];
    const reconnects: number[] = [];
    const failed: string[] = [];
    const stop = startEventStream('token', {
      onEvent: (event) => events.push(event),
      onStateChange: () => {},
      onUnauthorized: () => {},
      onReconnect: () => reconnects.push(1),
      onStreamFailed: (message) => failed.push(message),
    }, 'c1', '/api/events', { maxAttempts: 3, inactivityTimeoutMs: 60000 });
    try {
      await vi.runAllTimersAsync();
      expect(events).toHaveLength(1);
      expect((events[0] as { event: string }).event).toBe('crawl.progress');
      // Live close resets the failure count, then three failed reconnects
      // exhaust the budget: 4 fetches, 3 reconnect attempts, 1 give-up.
      expect(fetchMock).toHaveBeenCalledTimes(4);
      expect(reconnects.length).toBe(3);
      expect(failed).toHaveLength(1);
    } finally {
      stop();
    }
  });

  it('gives up after max attempts and surfaces the failure instead of retrying forever', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('network down'));
    vi.stubGlobal('fetch', fetchMock);
    const states: string[] = [];
    const failed: string[] = [];
    const stop = startEventStream('token', {
      onEvent: () => {},
      onStateChange: (state) => states.push(state),
      onUnauthorized: () => {},
      onStreamFailed: (message) => failed.push(message),
    }, 'c1', '/api/events', { maxAttempts: 3, inactivityTimeoutMs: 60000 });
    try {
      await vi.runAllTimersAsync();
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(failed).toHaveLength(1);
      expect(failed[0]).toContain('3 failed attempts');
      expect(states).toContain('error');
      // Advancing further must not schedule more fetches.
      await vi.runAllTimersAsync();
      expect(fetchMock).toHaveBeenCalledTimes(3);
    } finally {
      stop();
    }
  });

  it('treats a silent stream as dead after the inactivity timeout and reconnects', async () => {
    // A stream whose reader never resolves: the inactivity timer must abort it.
    const fetchMock = vi.fn().mockImplementation((_url: string, init?: { signal?: AbortSignal }) => {
      const signal = init?.signal;
      return Promise.resolve({
        ok: true,
        status: 200,
        body: {
          getReader() {
            return {
              read: () => new Promise((_resolve, reject) => {
                signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')), { once: true });
              }),
            };
          },
        },
      });
    });
    vi.stubGlobal('fetch', fetchMock);
    const reconnects: number[] = [];
    const stop = startEventStream('token', {
      onEvent: () => {},
      onStateChange: () => {},
      onUnauthorized: () => {},
      onReconnect: () => reconnects.push(1),
    }, 'c1', '/api/events', { maxAttempts: 5, inactivityTimeoutMs: 1000 });
    try {
      await vi.advanceTimersByTimeAsync(1000);
      await vi.advanceTimersByTimeAsync(1000);
      expect(fetchMock.mock.calls.length).toBeGreaterThanOrEqual(2);
      expect(reconnects.length).toBeGreaterThanOrEqual(1);
    } finally {
      stop();
    }
  });
});
