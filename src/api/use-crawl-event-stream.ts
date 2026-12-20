import { useEffect, useRef } from 'react';
import { startEventStream } from './sse';
import type { ApiEvent } from './types';
import type { StreamState } from './sse';

type UseCrawlEventStreamOptions = {
  token: string | null;
  crawlId: string | undefined;
  onEvent?: (event: ApiEvent) => void;
  onStateChange?: (state: StreamState) => void;
  onUnauthorized?: () => void;
  /** Re-fetch current state from the REST API when the stream (re)connects. */
  onReconnect?: () => void;
  /** Called once when the stream gives up after max retries. */
  onStreamFailed?: (message: string) => void;
  /** Increment to restart the stream (used by the UI Retry action). */
  retryKey?: number;
};

/**
 * Hook that subscribes to the authenticated SSE event stream for a specific crawl.
 * Automatically starts the stream on mount, tears it down on unmount or when
 * the crawlId/token changes, and keeps callback references stable via refs so
 * the effect does not re-run on every render.
 */
export function useCrawlEventStream({
  token,
  crawlId,
  onEvent,
  onStateChange,
  onUnauthorized,
  onReconnect,
  onStreamFailed,
  retryKey = 0,
}: UseCrawlEventStreamOptions) {
  const callbacksRef = useRef({ onEvent, onStateChange, onUnauthorized, onReconnect, onStreamFailed });
  callbacksRef.current = { onEvent, onStateChange, onUnauthorized, onReconnect, onStreamFailed };

  useEffect(() => {
    if (!token || !crawlId) return undefined;

    const stop = startEventStream(token, {
      onEvent: (event: ApiEvent) => {
        callbacksRef.current.onEvent?.(event);
      },
      onStateChange: (state: StreamState) => {
        callbacksRef.current.onStateChange?.(state);
      },
      onUnauthorized: () => {
        callbacksRef.current.onUnauthorized?.();
      },
      onReconnect: () => {
        callbacksRef.current.onReconnect?.();
      },
      onStreamFailed: (message: string) => {
        callbacksRef.current.onStreamFailed?.(message);
      },
    }, crawlId);

    return stop;
  }, [token, crawlId, retryKey]);
}
