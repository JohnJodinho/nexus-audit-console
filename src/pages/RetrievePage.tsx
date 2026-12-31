import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LoaderCircle } from 'lucide-react';
import { retrieveChunks, ApiError } from '../api/client';
import type { RetrieveResponse } from '../api/types';
import { useAuth } from '../auth';
import { ApiErrorState } from '../components/feedback/ApiErrorState';
import { LoadingState } from '../components/feedback/States';

function formatScore(score: number | null | undefined) {
  if (score === null || score === undefined) return 'n/a';
  return score.toFixed(2);
}

export function RetrievePage() {
  const { crawlId = '' } = useParams();
  const { token, signOutExpired } = useAuth();
  const [query, setQuery] = useState('');
  const [useReranker, setUseReranker] = useState(true);
  const [result, setResult] = useState<RetrieveResponse | null>(null);
  const [traceId, setTraceId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState('');

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const trimmed = query.trim();
    if (!token || !trimmed || loading) return;
    setLoading(true);
    setError(null);
    setSearched(trimmed);
    try {
      const response = await retrieveChunks(token, crawlId, trimmed, 10, useReranker, signOutExpired);
      setResult(response.data);
      setTraceId(response.traceId);
    } catch (value) {
      setError(value);
      setResult(null);
      setTraceId(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-stack">
      <div className="page-heading">
        <div>
          <div className="eyebrow">Query layer</div>
          <h1>Retrieve</h1>
          <p>Run a retrieval pass over this crawl and see the chunks it returns, with their scores.</p>
        </div>
        <Link className="button button-quiet" to={`/crawls/${crawlId}`}>Back to summary</Link>
      </div>

      <form className="inline-search" onSubmit={(event) => { void submit(event); }}>
        <input
          className="form-input"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="business mission purpose"
          aria-label="Retrieval query"
          required
        />
        <label className="checkbox-filter">
          <input type="checkbox" checked={useReranker} onChange={(event) => setUseReranker(event.target.checked)} />
          Reranker
        </label>
        <button className="button button-primary" type="submit" disabled={loading}>
          {loading ? <LoaderCircle className="spin" size={15} /> : 'Retrieve'}
        </button>
      </form>

      {loading && <LoadingState />}
      {error !== null && !loading && (
        <ApiErrorState error={error} onRetry={() => void submit()} />
      )}
      {error instanceof ApiError && error.status === 0 && (
        <div className="error-box" role="alert">
          <span>The API could not be reached. The trace ID and reason are unavailable for this call.</span>
        </div>
      )}

      {result && !loading && (
        <section className="panel result-panel">
          <div className="panel-header">
            <div>
              <h2>{result.results.length} chunks</h2>
              <p>{searched} &middot; {result.retrieval_mode}{result.reranked ? ' &middot; reranked' : ' &middot; not reranked'} &middot; {result.total_candidates} candidates</p>
            </div>
          </div>
          <div className="detail-grid">
            <div className="detail-row"><span>Trace ID</span><span className="mono-text">{traceId ?? 'not returned'}</span></div>
            {result.reason && (
              <div className="detail-row"><span>Reason</span><span><strong>{result.reason.code}</strong> &middot; {result.reason.detail}</span></div>
            )}
          </div>
          {result.results.length === 0 && (
            <div className="empty-row">No chunks matched this query.</div>
          )}
          {result.results.map((item) => (
            <div key={item.chunk_id} className="finding-evidence">
              <span>
                Rank {item.rerank_score !== null && item.rerank_score !== undefined ? `rerank ${formatScore(item.rerank_score)}` : 'no rerank score'}
                {item.bm25_rank !== null && item.bm25_rank !== undefined ? ` &middot; BM25 rank ${item.bm25_rank}` : ''}
                {item.vector_rank !== null && item.vector_rank !== undefined ? ` &middot; vector rank ${item.vector_rank}` : ''}
                {item.rrf_score !== null && item.rrf_score !== undefined ? ` &middot; RRF ${formatScore(item.rrf_score)}` : ''}
              </span>
              <p>{item.snippet}</p>
              {item.url && <a href={item.url} target="_blank" rel="noreferrer">{item.url}</a>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
