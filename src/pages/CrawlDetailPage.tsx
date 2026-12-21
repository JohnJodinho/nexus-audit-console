import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, LoaderCircle } from 'lucide-react';
import { Link, useLocation, useParams } from 'react-router-dom';
import { exportCrawl, getCrawl, getCrawlStatus, request } from '../api/client';
import { useCrawlEventStream } from '../api/use-crawl-event-stream';
import type { StreamState } from '../api/sse';
import type { CrawlListItem, CrawlStatusResponse } from '../api/types';
import { useAuth } from '../auth';
import { ActionButton, type CrawlAction } from '../components/crawl/ActionButton';
import { ProgressBar } from '../components/crawl/ProgressBar';
import { StatusBadge } from '../components/crawl/StatusBadge';
import { ApiErrorState } from '../components/feedback/ApiErrorState';
import { ErrorState, LoadingState } from '../components/feedback/States';
import { labelForStatus, isActiveStatus } from '../data/crawl-status';
import { crawlProgress, excludedReasonsLabel, processedPagesLabel, progressLabel } from '../lib/crawl-progress';
import { useRefreshScheduler } from '../lib/use-refresh-scheduler';

export function CrawlDetailPage() {
  const { crawlId } = useParams();
  const { token, signOutExpired } = useAuth();
  const location = useLocation();
  const [crawl, setCrawl] = useState<CrawlListItem | null>(null);
  const [crawlStatus, setCrawlStatus] = useState<CrawlStatusResponse | null>(null);
  const [error, setError] = useState('');
  const [loadError, setLoadError] = useState<unknown>(null);
  const [action, setAction] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [streamState, setStreamState] = useState<StreamState>('disconnected');
  const [streamError, setStreamError] = useState('');
  const [streamRetryKey, setStreamRetryKey] = useState(0);
  const [liveUrl, setLiveUrl] = useState<string | null>(null);
  // Notice carried from NewCrawlPage on a duplicate create (P2-10).
  const [notice, setNotice] = useState((location.state as { notice?: string } | null)?.notice ?? '');

  const load = useCallback(async () => {
    if (!token || !crawlId) return;
    try {
      const [crawlResult, statusResult] = await Promise.all([
        getCrawl(token, crawlId, signOutExpired),
        getCrawlStatus(token, crawlId, signOutExpired),
      ]);
      setCrawl(crawlResult);
      setCrawlStatus(statusResult);
      setError('');
      setLoadError(null);
    }
    catch (value) {
      setError(value instanceof Error ? value.message : 'Unable to load crawl.');
      setLoadError(value);
    }
  }, [token, crawlId, signOutExpired]);
  const { refresh, schedule } = useRefreshScheduler(load);
  useEffect(() => { void refresh(); }, [crawlId, refresh, token]);

  // Polling fallback: while the crawl is active and the live stream is not
  // connected, re-fetch status every 10 s so a dropped stream can never
  // leave a stale Queued display. Stops once the stream connects or the
  // crawl reaches a terminal state.
  useEffect(() => {
    if (!crawl || !isActiveStatus(crawl.status) || streamState === 'connected') return undefined;
    const timer = window.setInterval(() => { void refresh(); }, 10000);
    return () => window.clearInterval(timer);
  }, [crawl, refresh, streamState]);

  // SSE: live updates for this specific crawl
  useCrawlEventStream({
    token,
    crawlId,
    retryKey: streamRetryKey,
    onEvent: (event) => {
      const data = event.data;
      if (!data) return;

      if (event.event === 'resync_required') {
        void refresh();
        return;
      }
      if (event.event === 'action.outcome') {
        void refresh();
        return;
      }
      if (event.event === 'crawl.progress' || event.event === 'crawl.stats_updated') {
        if (typeof data.latest_url === 'string') setLiveUrl(data.latest_url);
        setCrawlStatus((current) => current ? {
          ...current,
          ...(typeof data.progress === 'number' ? { progress: data.progress } : {}),
          ...(typeof data.pages_discovered === 'number' ? { pages_discovered: data.pages_discovered } : {}),
          ...(typeof data.pages_processed === 'number' ? { pages_processed: data.pages_processed } : {}),
          ...(typeof data.pages_failed === 'number' ? { pages_failed: data.pages_failed } : {}),
          ...(typeof data.findings_count === 'number' ? { findings_count: data.findings_count } : {}),
          ...(typeof data.discovery_complete === 'boolean' ? { discovery_complete: data.discovery_complete } : {}),
        } : current);
        return;
      }
      if (event.event === 'crawl.status_changed') {
        if (typeof data.status === 'string') {
          const status = data.status;
          setCrawl((current) => current ? { ...current, status } : current);
        }
        // Completion frames carry the final discovered count and
        // discovery_complete: true — apply them immediately, don't wait
        // for the scheduled re-fetch.
        setCrawlStatus((current) => current ? {
          ...current,
          ...(typeof data.pages_discovered === 'number' ? { pages_discovered: data.pages_discovered } : {}),
          ...(typeof data.discovery_complete === 'boolean' ? { discovery_complete: data.discovery_complete } : {}),
        } : current);
        schedule();
        return;
      }
      if (event.event === 'crawl.completed') {
        // Terminal state must be visible even if no further frames arrive.
        setCrawlStatus((current) => current ? {
          ...current,
          ...(typeof data.pages_discovered === 'number' ? { pages_discovered: data.pages_discovered } : {}),
          ...(typeof data.discovery_complete === 'boolean' ? { discovery_complete: data.discovery_complete } : {}),
        } : current);
        void refresh();
        return;
      }
      if (event.event === 'finding.available') {
        schedule();
        return;
      }
      if (event.event === 'crawl.deleted') {
        window.location.assign('/crawls');
        return;
      }

      if (event.event === 'page.available') {
        if (typeof data.latest_url === 'string') setLiveUrl(data.latest_url);
        schedule();
        return;
      }

    },
    onStateChange: setStreamState,
    onUnauthorized: signOutExpired,
    // A (re)connect must re-fetch current status from REST: the stream may
    // have been down while the crawl finished.
    onReconnect: () => { void refresh(); },
    onStreamFailed: (message) => setStreamError(message),
  });
  async function runAction(name: CrawlAction) {
    if (!token || !crawlId) return;
    setAction(name); setError('');
    try { await request(`/api/crawls/${encodeURIComponent(crawlId)}/${name}`, { method: 'POST' }, token, signOutExpired); await refresh(); }
    catch (value) { setError(value instanceof Error ? value.message : 'Action failed.'); }
    finally { setAction(''); }
  }
  async function deleteCrawl() {
    if (!token || !crawlId) return;
    setAction('delete'); setError('');
    try { await request(`/api/crawls/${encodeURIComponent(crawlId)}`, { method: 'DELETE' }, token, signOutExpired); window.location.assign('/crawls'); }
    catch (value) { setError(value instanceof Error ? value.message : 'Delete failed.'); setAction(''); }
  }
  async function download(format: 'json' | 'markdown') {
    if (!token || !crawlId) return;
    setAction(`export-${format}`); setError('');
    try {
      const result = await exportCrawl(token, crawlId, format, signOutExpired);
      if (!result.content) {
        setError('The export response contained no content, so nothing was downloaded.');
        return;
      }
      const blob = new Blob([result.content], { type: format === 'json' ? 'application/json' : 'text/markdown' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${crawlId}-report.${format === 'json' ? 'json' : 'md'}`;
      anchor.click();
      URL.revokeObjectURL(url);
    } catch (value) { setError(value instanceof Error ? value.message : 'Export failed.'); }
    finally { setAction(''); }
  }
  if (loadError && !crawl) return <ApiErrorState error={loadError} onRetry={() => void refresh()} />;
  if (error && !crawl) return <ErrorState message={error} onRetry={() => void refresh()} />;
  if (!crawl) return <LoadingState />;
  const normalized = crawl.status.toLowerCase();
  const target = crawl.target_domain ?? crawl.target_url ?? crawlId;
  const canPause = ['queued', 'running'].includes(normalized);
  const canResume = normalized === 'paused';
  const progressSource = { ...crawl, ...crawlStatus };
  const progress = crawlProgress(progressSource);
  // Findings count comes from the status endpoint (C-5): getCrawl never returns it.
  const findingsCount = crawlStatus?.findings_count ?? crawl.findings_count;
  const streamLabel = streamState === 'connected' ? 'Live' : streamState === 'reconnecting' ? 'Reconnecting' : streamState === 'error' ? 'Stream error' : 'Offline';
  return (
    <div className="space-stack">
      <Link to="/crawls" className="back-link"><ArrowLeft size={15} />Back to crawls</Link>
      <div className="detail-heading"><div><div className="eyebrow">Crawl detail</div><h1>{crawl.target_domain ?? crawl.target_url}</h1><p className="mono-text">{crawl.id}</p></div><div className="action-row"><StatusBadge status={crawl.status} /><span className={`stream-indicator stream-${streamState}`}>{streamLabel}</span>{canPause && <ActionButton label="Pause" name="pause" active={action} onClick={runAction} />}{canResume && <ActionButton label="Resume" name="resume" active={action} onClick={runAction} />}<button className="button button-quiet" onClick={() => void runAction('cancel')} disabled={action !== '' || ['completed', 'finished', 'cancelled', 'failed'].includes(normalized)}>Cancel</button></div></div>
      {notice && <div className="notice-box" role="status">{notice}<button type="button" className="notice-dismiss" aria-label="Dismiss" onClick={() => setNotice('')}>×</button></div>}
      {streamState === 'error' && (
        <div className="error-box" role="alert">
          <span>{streamError || 'Live updates stopped.'} The numbers above may be out of date.</span>
          <button className="button button-quiet" type="button" onClick={() => { setStreamError(''); setStreamRetryKey((value) => value + 1); void refresh(); }}>Retry live updates</button>
        </div>
      )}
      {isActiveStatus(crawl.status) && (
        <>
          <ProgressBar
            progress={progress}
            label={progressLabel(progressSource)}
            value={processedPagesLabel(progressSource)}
            indeterminate={progress === null}
          />
          {liveUrl && (
            <div className="live-activity"><span className="live-dot" /><span>Currently crawling</span><span className="live-url">{liveUrl}</span></div>
          )}
        </>
      )}
      {error && <div className="error-box" role="alert">{error}</div>}
      <section className="detail-grid"><Metric label="Status" value={labelForStatus(crawl.status)} /><Metric label="Pages processed" value={String(crawl.pages_processed ?? '—')} /><Metric label="Pages failed" value={String(crawl.pages_failed ?? '—')} /><Metric label="Findings" value={String(findingsCount ?? '—')} /><Metric label="Pages excluded" value={String(crawlStatus?.pages_excluded ?? 'n/a')} detail={excludedReasonsLabel(progressSource)} /><Metric label="Still queued" value={String(crawlStatus?.pages_queued ?? 'n/a')} /></section>
      <section className="panel detail-card"><div className="panel-header"><div><h2>Lifecycle actions</h2><p>Actions are sent to the API and may be rejected if the crawl state has changed.</p></div></div><div className="action-row detail-actions"><ActionButton label="Retry failed tasks" name="retry-failed" active={action} onClick={runAction} /><ActionButton label="Consolidate report" name="consolidate" active={action} onClick={runAction} /><button className="button button-quiet" onClick={() => void download('json')} disabled={action !== ''}>Export JSON</button><button className="button button-quiet" onClick={() => void download('markdown')} disabled={action !== ''}>Export Markdown</button><button className="button button-danger" onClick={() => setConfirmDelete(true)} disabled={action !== ''}>{action === 'delete' ? <LoaderCircle className="spin" size={14} /> : null}Delete crawl</button></div></section>{confirmDelete && <div className="dialog-layer" role="presentation"><section className="dialog" role="alertdialog" aria-modal="true" aria-labelledby="delete-title"><div className="eyebrow">Permanent action</div><h2 id="delete-title">Delete this crawl?</h2><p className="dialog-copy">This permanently deletes <strong>{target}</strong>, including associated database records, Redis state, and storage assets. This cannot be undone.</p><div className="dialog-actions"><button className="button button-quiet" onClick={() => setConfirmDelete(false)}>Keep crawl</button><button className="button button-danger" onClick={() => { setConfirmDelete(false); void deleteCrawl(); }}>Delete permanently</button></div></section></div>}
    </div>
  );
}

function Metric({ label, value, detail }: { label: string; value: string; detail?: string }) {
  return <article className="kpi-card detail-metric"><div className="kpi-label">{label}</div><strong>{value}</strong>{detail ? <span className="kpi-trend">{detail}</span> : null}</article>;
}
