import type { ApiEvent } from './types';
import { appConfig } from '../config';
import { reportClientEvent } from '../lib/observability';

export type StreamState = 'connected' | 'reconnecting' | 'disconnected' | 'error';
export type StreamCallbacks = {
  onEvent: (event: ApiEvent) => void;
  onStateChange: (state: StreamState) => void;
  onUnauthorized: () => void;
  onError?: (message: string) => void;
  /**
   * Called at the start of every (re)connect attempt after the first, and
   * when a live stream drops. Consumers must re-fetch current state from
   * the REST API here — a dropped stream must never leave a stale display
   * (e.g. a crawl that finished while the stream was down).
   */
  onReconnect?: () => void;
  /**
   * Called once, when the stream gives up after the max retry attempts.
   * The stream does not retry again after this; the UI must surface the
   * failure with a Retry action.
   */
  onStreamFailed?: (message: string) => void;
};

export type StreamOptions = {
  /** Failed connect attempts before giving up. Default 5. */
  maxAttempts?: number;
  /** Milliseconds with no bytes received before the stream is treated as dead. Default 60_000. */
  inactivityTimeoutMs?: number;
};

/** Count of SSE frames dropped because their `data:` payload was not valid JSON. */
export const sseDiagnostics = { malformedFrames: 0 };

export function resetSseDiagnostics() {
  sseDiagnostics.malformedFrames = 0;
}

export function parseSseFrame(frame: string): ApiEvent | undefined {
  let id: string | undefined;
  let event = 'message';
  const dataLines: string[] = [];
  frame.split(/\r?\n/).forEach((line) => {
    if (line.startsWith(':')) return;
    if (line.startsWith('id:')) id = line.slice(3).trim();
    if (line.startsWith('event:')) event = line.slice(6).trim();
    if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
  });
  if (dataLines.length === 0) return undefined;
  try {
    return { id, event, data: JSON.parse(dataLines.join('\n')) };
  } catch {
    // Surface malformed frames instead of silently dropping them: count and
    // log, but never crash the stream. The caller also reports via onError.
    sseDiagnostics.malformedFrames += 1;
    console.warn('Malformed SSE frame dropped (invalid JSON in data:).', { frame: frame.slice(0, 200) });
    return undefined;
  }
}

export function startEventStream(
  token: string,
  callbacks: StreamCallbacks,
  crawlId?: string,
  endpoint = '/api/events',
  options: StreamOptions = {},
) {
  const maxAttempts = options.maxAttempts ?? 5;
  const inactivityTimeoutMs = options.inactivityTimeoutMs ?? 60000;
  let currentController: AbortController | null = null;
  let lastEventId: string | undefined;
  let stopped = false;
  let attempts = 0;
  let failedAttempts = 0;
  let retryDelay = 1000;
  const seenEventIds = new Set<string>();

  const connect = async () => {
    if (stopped) return;
    attempts += 1;
    // Phase 3 Part B (W-3): how long this connection lived, for the
    // disconnect report if it drops.
    const attemptStartedAt = Date.now();
    if (attempts > 1) {
      callbacks.onStateChange('reconnecting');
      callbacks.onReconnect?.();
      // A reconnect is being attempted after a drop: report it (the
      // drop itself is reported as sse_disconnect in the catch below).
      void reportClientEvent(token, {
        event_type: 'sse_reconnect',
        crawl_id: crawlId,
        retry_count: failedAttempts,
      });
    } else {
      callbacks.onStateChange('connected');
    }
    const query = endpoint === '/api/events' && crawlId ? `?crawl_id=${encodeURIComponent(crawlId)}` : '';
    const controller = new AbortController();
    currentController = controller;
    let inactivityTimer: ReturnType<typeof setTimeout> | undefined;
    // Whether this connection already counted as a failure (set on the
    // clean-close path so the catch block does not count it twice).
    let counted = false;
    // Whether this connection delivered any bytes: a stream that connects
    // and then ends immediately, with no data, is a failed attempt, not a
    // healthy stream — otherwise an empty stream would retry forever.
    let receivedChunk = false;
    const armInactivityTimer = () => {
      if (inactivityTimer !== undefined) clearTimeout(inactivityTimer);
      inactivityTimer = setTimeout(() => {
        // No bytes for the whole window: treat the stream as dead so the
        // retry path (and the consumer's REST re-fetch) runs.
        controller.abort();
      }, inactivityTimeoutMs);
    };
    try {
      const response = await fetch(`${appConfig.apiBaseUrl}${endpoint}${query}`, {
        headers: { Accept: 'text/event-stream', Authorization: `Bearer ${token}`, ...(lastEventId ? { 'Last-Event-ID': lastEventId } : {}) },
        signal: controller.signal,
      });
      if (response.status === 401) { callbacks.onUnauthorized(); return; }
      if (!response.ok || !response.body) throw new Error('Event stream unavailable');
      callbacks.onStateChange('connected');
      retryDelay = 1000;
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      armInactivityTimer();
      while (!stopped) {
        const { done, value } = await reader.read();
        if (done) break;
        receivedChunk = true;
        armInactivityTimer();
        buffer += decoder.decode(value, { stream: true });
        const frames = buffer.split(/\r?\n\r?\n/);
        buffer = frames.pop() ?? '';
        frames.forEach((frame) => {
          const parsed = parseSseFrame(frame);
          if (!parsed && frame.includes('data:')) {
            callbacks.onError?.('The event stream returned malformed event data.');
            return;
          }
          if (!parsed || (parsed.id && seenEventIds.has(parsed.id))) return;
          if (parsed.id) { lastEventId = parsed.id; seenEventIds.add(parsed.id); }
          if (parsed.event === 'resync_required') lastEventId = undefined;
          callbacks.onEvent(parsed);
        });
      }
      if (!stopped) {
        // Clean close: a stream that delivered data was healthy, so the
        // consecutive-failure count resets; a stream that closed without a
        // single byte counts as a failed attempt.
        if (receivedChunk) failedAttempts = 0;
        else failedAttempts += 1;
        counted = true;
        throw new Error('Event stream ended');
      }
    } catch (error) {
      if (stopped) return;
      if (inactivityTimer !== undefined) clearTimeout(inactivityTimer);
      if (!counted) failedAttempts += 1;
      const message = error instanceof Error ? error.message : 'The event stream failed.';
      callbacks.onError?.(message);
      // Phase 3 Part B (W-3): report the drop to the backend (one row
      // per disconnect, with the connection's lifetime and the retry
      // count). Fire-and-forget; a failed report never breaks the UI.
      const durationSeconds = (Date.now() - attemptStartedAt) / 1000;
      if (failedAttempts >= maxAttempts) {
        // Give up: retrying forever silently is what left finished crawls
        // showing as Queued. Surface the failure and let the user retry.
        callbacks.onStateChange('error');
        callbacks.onStreamFailed?.(`Live updates stopped after ${failedAttempts} failed attempts. ${message}`);
        void reportClientEvent(token, {
          event_type: 'sse_disconnect',
          crawl_id: crawlId,
          duration_seconds: durationSeconds,
          retry_count: failedAttempts,
        });
        return;
      }
      void reportClientEvent(token, {
        event_type: 'sse_disconnect',
        crawl_id: crawlId,
        duration_seconds: durationSeconds,
        retry_count: failedAttempts,
      });
      callbacks.onStateChange('reconnecting');
      setTimeout(connect, retryDelay);
      retryDelay = Math.min(retryDelay * 2, 30000);
    } finally {
      if (inactivityTimer !== undefined) clearTimeout(inactivityTimer);
      if (currentController === controller) currentController = null;
    }
  };
  void connect();
  return () => {
    stopped = true;
    callbacks.onStateChange('disconnected');
    currentController?.abort();
  };
}

export function startPreviewEventStream(token: string, crawlId: string, previewId: string, callbacks: StreamCallbacks, options: StreamOptions = {}) {
  return startEventStream(token, callbacks, undefined, `/api/crawls/${encodeURIComponent(crawlId)}/exports/previews/${encodeURIComponent(previewId)}/events`, options);
}
