import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getDlq, getTelemetry } from '../api/client';
import { useCrawlEventStream } from '../api/use-crawl-event-stream';
import type { StreamState } from '../api/sse';
import type { DlqResponse, Telemetry } from '../api/types';
import { useAuth } from '../auth';
import { ApiErrorState } from '../components/feedback/ApiErrorState';
import { LoadingState } from '../components/feedback/States';

export function OperationsPage() {
  const { crawlId = '' } = useParams();
  const { token, signOutExpired } = useAuth();
  const [telemetry, setTelemetry] = useState<Telemetry | null>(null);
  const [dlq, setDlq] = useState<DlqResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [streamState, setStreamState] = useState<StreamState>('disconnected');
  const [streamError, setStreamError] = useState('');
  const [streamRetryKey, setStreamRetryKey] = useState(0);
  const load = useCallback(async () => {
    if (!token) return;
    setError(null);
    try { const [telemetryResult, dlqResult] = await Promise.all([getTelemetry(token, crawlId, signOutExpired), getDlq(token, crawlId, signOutExpired)]); setTelemetry(telemetryResult); setDlq(dlqResult); }
    catch (value) { setError(value); }
  }, [token, crawlId, signOutExpired]);
  useEffect(() => { void load(); }, [load]);

  // SSE: refresh telemetry/DLQ on crawl events
  useCrawlEventStream({
    token,
    crawlId,
    retryKey: streamRetryKey,
    onEvent: (event) => {
      if (event.event === 'resync_required') { void load(); return; }
      if (event.event === 'page.available' || event.event === 'crawl.stats_updated' || event.event === 'crawl.progress' || event.event === 'crawl.completed' || event.event === 'crawl.deleted') {
        void load();
        return;
      }
    },
    onStateChange: setStreamState,
    onUnauthorized: signOutExpired,
    onReconnect: () => { void load(); },
    onStreamFailed: (message) => setStreamError(message),
  });
  if (error) return <ApiErrorState error={error} onRetry={() => void load()} />;
  if (!telemetry || !dlq) return <LoadingState />;
  const streamLabel = streamState === 'connected' ? 'Live' : streamState === 'reconnecting' ? 'Reconnecting' : streamState === 'error' ? 'Stream error' : 'Offline';
  return <div className="space-stack"><div className="page-heading"><div><div className="eyebrow">Runtime telemetry</div><h1>Operations</h1><p>Monitor dropped links and dead-letter queue activity.</p></div><div className={`stream-indicator stream-${streamState}`}>{streamLabel}</div><Link className="button button-quiet" to={`/crawls/${crawlId}`}>Back to summary</Link></div>{streamError && <div className="error-box" role="alert"><span>{streamError} The numbers below may be out of date.</span><button className="button button-quiet" type="button" onClick={() => { setStreamError(''); setStreamRetryKey((value) => value + 1); void load(); }}>Retry live updates</button></div>}<div className="detail-grid"><Metric label="Dropped links" value={readMetric(telemetry, 'total_dropped', 'total_dropped_links')} /><Metric label="DLQ items" value={readMetric(dlq, 'total_failed_tasks', 'count', 'total')} /><Metric label="Reason groups" value={readMetric(telemetry, 'dropped_reasons', 'reason_counts', 'reasons')} /><Metric label="Recent events" value={readMetric(telemetry, 'recent_events', 'events')} /></div><section className="panel detail-card"><div className="panel-header"><div><h2>Operational payload</h2><p>Raw API response is shown as escaped JSON for inspection.</p></div></div><pre className="json-preview">{JSON.stringify({ telemetry, dlq }, null, 2)}</pre></section></div>;
}

function readMetric(payload: Record<string, unknown>, ...keys: string[]) {
  for (const key of keys) {
    const value = payload[key];
    if (typeof value === 'number' || typeof value === 'string') return String(value);
    if (Array.isArray(value)) return String(value.length);
    if (value && typeof value === 'object') return String(Object.keys(value).length);
  }
  return '—';
}

function Metric({ label, value }: { label: string; value: string }) {
  return <article className="kpi-card detail-metric"><div className="kpi-label">{label}</div><strong>{value}</strong></article>;
}
