import { appConfig } from '../config';

/**
 * Console-side observability reporting (Phase 3 Part B, W-3/B.5).
 *
 * The console reports its own SSE disconnects to the backend
 * (`POST /api/telemetry/client-events`), which writes one `system_logs`
 * row with `component='console'`. Fire-and-forget: telemetry must never
 * break the UI, so this swallows its own errors — including a missing
 * token (e.g. a stream that drops after sign-out).
 */

export type ClientEventType = 'sse_disconnect' | 'sse_reconnect';

export type ClientEvent = {
  event_type: ClientEventType;
  /** Crawl slug the stream was watching, when there is one. */
  crawl_id?: string;
  /** Seconds the stream lived before it dropped. */
  duration_seconds?: number;
  /** Consecutive failed attempts at the time of the report. */
  retry_count?: number;
  details?: Record<string, unknown>;
};

export async function reportClientEvent(token: string, event: ClientEvent): Promise<void> {
  if (!token) return;
  try {
    await fetch(`${appConfig.apiBaseUrl}/api/telemetry/client-events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(event),
    });
  } catch {
    // Telemetry is best-effort by design; a failed report is silent.
  }
}
