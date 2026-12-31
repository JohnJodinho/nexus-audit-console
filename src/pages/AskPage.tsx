import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LoaderCircle } from 'lucide-react';
import { askQuestion, ApiError } from '../api/client';
import type { AskResponse } from '../api/types';
import { useAuth } from '../auth';
import { ApiErrorState } from '../components/feedback/ApiErrorState';
import { LoadingState } from '../components/feedback/States';

function formatScore(score: number | null | undefined) {
  if (score === null || score === undefined) return 'n/a';
  return score.toFixed(2);
}

export function AskPage() {
  const { crawlId = '' } = useParams();
  const { token, signOutExpired } = useAuth();
  const [question, setQuestion] = useState('');
  const [multiHop, setMultiHop] = useState(true);
  const [result, setResult] = useState<AskResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(false);
  const [asked, setAsked] = useState('');

  const submit = async (event?: React.FormEvent) => {
    event?.preventDefault();
    const trimmed = question.trim();
    if (!token || !trimmed || loading) return;
    setLoading(true);
    setError(null);
    setAsked(trimmed);
    try {
      setResult(await askQuestion(token, crawlId, trimmed, multiHop, signOutExpired));
    } catch (value) {
      setError(value);
      setResult(null);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-stack">
      <div className="page-heading">
        <div>
          <div className="eyebrow">Query layer</div>
          <h1>Ask</h1>
          <p>Ask a question about this crawl. The answer comes only from what the site says, with a citation per claim.</p>
        </div>
        <Link className="button button-quiet" to={`/crawls/${crawlId}`}>Back to summary</Link>
      </div>

      <form className="inline-search" onSubmit={(event) => { void submit(event); }}>
        <input
          className="form-input"
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          placeholder="What is this business about?"
          aria-label="Question"
          required
        />
        <label className="checkbox-filter">
          <input type="checkbox" checked={multiHop} onChange={(event) => setMultiHop(event.target.checked)} />
          Multi-hop
        </label>
        <button className="button button-primary" type="submit" disabled={loading}>
          {loading ? <LoaderCircle className="spin" size={15} /> : 'Ask'}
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
              <h2>{result.verdict === 'answered' ? 'Answered' : 'Not stated'}</h2>
              <p>{asked} &middot; route {result.route} &middot; {result.retrieval_mode}{result.enriched ? ' &middot; enriched' : ''}</p>
            </div>
          </div>
          <div className="detail-grid">
            <div className="detail-row"><span>Trace ID</span><span className="mono-text">{result.trace_id ?? 'not returned'}</span></div>
            {result.reason && (
              <div className="detail-row"><span>Reason</span><span><strong>{result.reason.code}</strong> &middot; {result.reason.detail}</span></div>
            )}
            {result.llm_status && typeof result.llm_status === 'object' && 'status' in result.llm_status && (
              <div className="detail-row"><span>LLM</span><span>{String(result.llm_status.status)}{'model' in result.llm_status ? ` &middot; ${String(result.llm_status.model)}` : ''}</span></div>
            )}
          </div>
          {result.answer && (
            <div className="content-output">{result.answer}</div>
          )}
          {result.hops && result.hops.length > 0 && (
            <div className="detail-list">
              {result.hops.map((hop) => (
                <div key={hop.hop} className="detail-card">
                  <div className="detail-heading"><strong>Hop {hop.hop}: {hop.sub_question}</strong><span>{hop.verdict}{hop.enriched && hop.enriched_query ? ` &middot; ${hop.enriched_query}` : ''}</span></div>
                  {hop.reason && <p><strong>{hop.reason.code}</strong> &middot; {hop.reason.detail}</p>}
                  {hop.evidence.map((item) => (
                    <div key={item.chunk_id} className="finding-evidence">
                      <span>Rank {item.rank} &middot; rerank {formatScore(item.rerank_score)}</span>
                      <p>{item.snippet}</p>
                      {item.url && <a href={item.url} target="_blank" rel="noreferrer">{item.url}</a>}
                    </div>
                  ))}
                </div>
              ))}
            </div>
          )}
          {(!result.hops || result.hops.length === 0) && result.evidence.map((item) => (
            <div key={item.chunk_id} className="finding-evidence">
              <span>Rank {item.rank} &middot; rerank {formatScore(item.rerank_score)}</span>
              <p>{item.snippet}</p>
              {item.url && <a href={item.url} target="_blank" rel="noreferrer">{item.url}</a>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
