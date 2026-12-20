import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { getGraph } from '../api/client';
import { useCrawlEventStream } from '../api/use-crawl-event-stream';
import type { StreamState } from '../api/sse';
import type { GraphResponse } from '../api/types';
import { useAuth } from '../auth';
import { ErrorState, LoadingState } from '../components/feedback/States';

export function GraphPage() {
  const { crawlId = '' } = useParams();
  const { token, signOutExpired } = useAuth();
  const [graph, setGraph] = useState<GraphResponse | null>(null);
  const [error, setError] = useState('');
  const [streamState, setStreamState] = useState<StreamState>('disconnected');
  const [streamError, setStreamError] = useState('');
  const [streamRetryKey, setStreamRetryKey] = useState(0);
  const load = useCallback(async () => {
    if (!token) return;
    setError('');
    try { setGraph(await getGraph(token, crawlId, signOutExpired)); } catch (value) { setError(value instanceof Error ? value.message : 'Unable to load graph.'); }
  }, [token, crawlId, signOutExpired]);
  useEffect(() => { void load(); }, [load]);

  // SSE: refresh graph when new nodes/edges are discovered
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
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;
  if (!graph) return <LoadingState />;
  const nodeCount = graph.nodes?.length ?? 0;
  const edgeCount = graph.edges?.length ?? 0;
  return <div className="space-stack"><div className="page-heading"><div><div className="eyebrow">Crawl topology</div><h1>Graph</h1><p>Bounded graph response for this crawl.</p></div><div className={`stream-indicator stream-${streamState}`}>{streamState === 'connected' ? 'Live' : streamState === 'reconnecting' ? 'Reconnecting' : streamState === 'error' ? 'Stream error' : 'Offline'}</div><Link className="button button-quiet" to={`/crawls/${crawlId}`}>Back to summary</Link></div>{streamError && <div className="error-box" role="alert"><span>{streamError} The graph below may be out of date.</span><button className="button button-quiet" type="button" onClick={() => { setStreamError(''); setStreamRetryKey((value) => value + 1); void load(); }}>Retry live updates</button></div>}<section className="panel graph-empty"><div className="graph-orbit"><span /><span /><span /><span /></div><h2>{nodeCount === 0 ? 'No graph data returned' : 'Graph data ready'}</h2><p>{nodeCount === 0 ? 'The API returned an empty graph for this crawl.' : `${nodeCount} nodes and ${edgeCount} edges are available for the graph renderer.`}</p></section></div>;
}
