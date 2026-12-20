import { useCallback, useEffect, useState } from 'react';
import { ChevronDown, LoaderCircle, Plus, Search } from 'lucide-react';
import { Link, useSearchParams } from 'react-router-dom';
import { ApiError, listCrawls } from '../api/client';
import { startEventStream, type StreamState } from '../api/sse';
import type { CrawlListItem } from '../api/types';
import { useAuth } from '../auth';
import { CrawlTable } from '../components/crawl/CrawlTable';
import { KpiStrip } from '../components/crawl/KpiStrip';
import { Pagination } from '../components/crawl/Pagination';
import { ErrorState, LoadingState } from '../components/feedback/States';
import { statusLabels, isActiveStatus } from '../data/crawl-status';
import { useRefreshScheduler } from '../lib/use-refresh-scheduler';

export function CrawlsPage() {
  const { token, signOutExpired } = useAuth();
  const [params, setParams] = useSearchParams();
  const [response, setResponse] = useState<{ total: number; limit: number; offset: number; crawls: CrawlListItem[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [streamState, setStreamState] = useState<StreamState>('disconnected');
  const [streamError, setStreamError] = useState('');
  const [streamRetryKey, setStreamRetryKey] = useState(0);
  const domain = params.get('domain') ?? '';
  const status = params.get('status') ?? '';
  const page = Math.max(0, Number(params.get('page') ?? '0') || 0);
  const limit = 20;

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true); setError('');
    try { setResponse(await listCrawls(token, { domain, status, limit, offset: page * limit }, signOutExpired)); }
    catch (value) { if (value instanceof ApiError && value.status !== 401) setError(value.message); else if (!(value instanceof ApiError)) setError('Unable to load crawls.'); }
    finally { setLoading(false); }
  }, [token, domain, status, page, signOutExpired]);

  const { refresh, schedule } = useRefreshScheduler(load);
  useEffect(() => { void refresh(); }, [domain, page, refresh, status, token]);

  // Polling fallback: while the live stream is down, re-fetch the list every
  // 15 s so a finished crawl cannot sit showing Queued.
  useEffect(() => {
    if (streamState === 'connected') return undefined;
    const timer = window.setInterval(() => { void refresh(); }, 15000);
    return () => window.clearInterval(timer);
  }, [refresh, streamState]);

  // Update a single crawl row in place from SSE event data (no full reload)
  const updateCrawlRow = useCallback((crawlId: string, updates: Partial<CrawlListItem>) => {
    setResponse(prev => {
      if (!prev) return prev;
      return {
        ...prev,
        crawls: prev.crawls.map(c => c.id === crawlId ? { ...c, ...updates } : c),
      };
    });
  }, []);

  // SSE: live invalidation for crawl list
  useEffect(() => {
    if (!token) return undefined;
    return startEventStream(token, {
      onEvent: (event) => {
        if (event.event === 'resync_required' || event.event === 'action.outcome') {
          schedule();
          return;
        }
        const data = event.data;
        const crawlId = data?.crawl_id;
        if (!crawlId) return;

        if (event.event === 'crawl.progress' || event.event === 'crawl.stats_updated') {
          const updates: Partial<CrawlListItem> = {};
          if (typeof data?.progress === 'number') updates.progress = data.progress;
          if (typeof data?.pages_discovered === 'number') updates.pages_discovered = data.pages_discovered;
          if (typeof data?.pages_processed === 'number') updates.pages_processed = data.pages_processed;
          if (typeof data?.pages_failed === 'number') updates.pages_failed = data.pages_failed;
          if (typeof data?.findings_count === 'number') updates.findings_count = data.findings_count;
          if (typeof data?.discovery_complete === 'boolean') updates.discovery_complete = data.discovery_complete;
          if (typeof data?.status === 'string') updates.status = data.status;
          updateCrawlRow(crawlId, updates);
          return;
        }
        if (event.event === 'page.available') {
          schedule();
          return;
        }
        if (event.event === 'crawl.status_changed' && typeof data?.status === 'string') {
          const updates: Partial<CrawlListItem> = { status: data.status };
          if (typeof data?.pages_discovered === 'number') updates.pages_discovered = data.pages_discovered;
          if (typeof data?.discovery_complete === 'boolean') updates.discovery_complete = data.discovery_complete;
          updateCrawlRow(crawlId, updates);
          return;
        }
        if (event.event === 'crawl.completed') {
          // A finished crawl must leave Queued/Running in the list even if
          // no further frames arrive.
          if (typeof data?.status === 'string') updateCrawlRow(crawlId, { status: data.status });
          const updates: Partial<CrawlListItem> = {};
          if (typeof data?.pages_discovered === 'number') updates.pages_discovered = data.pages_discovered;
          if (typeof data?.discovery_complete === 'boolean') updates.discovery_complete = data.discovery_complete;
          if (Object.keys(updates).length > 0) updateCrawlRow(crawlId, updates);
          schedule();
          return;
        }
        // Any other crawl.* event triggers a full refresh
        if (event.event === 'crawl.created' || event.event === 'crawl.deleted') schedule();
      },
      onStateChange: setStreamState,
      onUnauthorized: signOutExpired,
      // A (re)connect must re-fetch current state from REST: the stream may
      // have been down while a crawl finished.
      onReconnect: () => { void refresh(); },
      onStreamFailed: (message) => setStreamError(message),
    });
  }, [token, schedule, updateCrawlRow, signOutExpired, streamRetryKey, refresh]);
  const updateFilter = (key: string, value: string) => { const next = new URLSearchParams(params); if (value) next.set(key, value); else next.delete(key); next.delete('page'); setParams(next); };
  const totalPages = Math.max(1, Math.ceil((response?.total ?? 0) / limit));
  const streamLabel = streamState === 'connected' ? 'Live' : streamState === 'reconnecting' ? 'Reconnecting' : streamState === 'error' ? 'Stream error' : 'Offline';
  return <div className="space-stack"><div className="page-heading"><div><div className="eyebrow">Overview</div><h1>Crawls</h1><p>Monitor web audits and review the issues they surface.</p></div><Link className="button button-primary" to="/crawls/new"><Plus size={16} />New crawl</Link></div><KpiStrip total={response?.total} active={response?.crawls.filter((crawl) => isActiveStatus(crawl.status)).length} />{streamState === 'error' && <div className="error-box" role="alert"><span>{streamError || 'Live updates stopped.'} The list below may be out of date.</span><button className="button button-quiet" type="button" onClick={() => { setStreamError(''); setStreamRetryKey((value) => value + 1); void refresh(); }}>Retry live updates</button></div>}<section className="panel crawl-panel"><div className="panel-header"><div><h2>Recent crawl activity</h2><p>{response ? `${response.total} crawls matching the current scope` : 'Loading crawl inventory'}</p></div><div className="panel-actions"><div className={`stream-indicator stream-${streamState}`}><span />{streamLabel}</div><button className="button button-quiet" onClick={() => void refresh()} disabled={loading}>{loading ? <LoaderCircle className="spin" size={15} /> : null}Refresh</button></div></div><div className="filter-row"><label className="search-field"><Search size={16} /><input type="search" placeholder="Search domains" value={domain} onChange={(event) => updateFilter('domain', event.target.value)} /></label><label className="select-field"><select value={status} onChange={(event) => updateFilter('status', event.target.value)}><option value="">All statuses</option>{Object.entries(statusLabels).map(([value, label]) => <option value={value} key={value}>{label}</option>)}</select><ChevronDown size={15} /></label></div>{loading && !response ? <LoadingState /> : !response && error ? <ErrorState message={error} onRetry={() => void refresh()} /> : <>{error && <div className="error-box" role="alert">{error}</div>}<CrawlTable rows={response?.crawls ?? []} /><Pagination page={page} totalPages={totalPages} onChange={(next) => { const query = new URLSearchParams(params); query.set('page', String(next)); setParams(query); }} /></>}</section></div>;
}
