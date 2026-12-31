import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { LoaderCircle } from 'lucide-react';
import { getEntityGraph, listEntities } from '../api/client';
import type { EntityGraphResponse, EntityListResponse } from '../api/types';
import { useAuth } from '../auth';
import { ApiErrorState } from '../components/feedback/ApiErrorState';
import { LoadingState } from '../components/feedback/States';

export function EntityGraphPage() {
  const { crawlId = '' } = useParams();
  const { token, signOutExpired } = useAuth();
  const [graph, setGraph] = useState<EntityGraphResponse | null>(null);
  const [entities, setEntities] = useState<EntityListResponse | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const [graphResult, listResult] = await Promise.all([
        getEntityGraph(token, crawlId, signOutExpired),
        listEntities(token, crawlId, signOutExpired),
      ]);
      setGraph(graphResult);
      setEntities(listResult);
    } catch (value) {
      setError(value);
    } finally {
      setLoading(false);
    }
  }, [token, crawlId, signOutExpired]);

  useEffect(() => { void load(); }, [load]);

  if (loading && !graph) return <LoadingState />;
  if (error !== null) return <ApiErrorState error={error} onRetry={() => void load()} />;
  if (!graph) return <LoadingState />;

  const people = (entities?.entities ?? []).filter((entity) => entity.label === 'PERSON');
  const organisations = (entities?.entities ?? []).filter((entity) => entity.label === 'ORG');
  const other = (entities?.entities ?? []).filter((entity) => entity.label !== 'PERSON' && entity.label !== 'ORG');

  return (
    <div className="space-stack">
      <div className="page-heading">
        <div>
          <div className="eyebrow">Query layer</div>
          <h1>Entity graph</h1>
          <p>People and organisations extracted from this crawl, with the edges between them.</p>
        </div>
        <div className="panel-actions">
          <button className="button button-quiet" type="button" onClick={() => void load()}><LoaderCircle size={15} />Refresh</button>
          <Link className="button button-quiet" to={`/crawls/${crawlId}`}>Back to summary</Link>
        </div>
      </div>

      {graph.total_nodes === 0 ? (
        <section className="panel graph-empty">
          <div className="graph-orbit"><span /><span /><span /><span /></div>
          <h2>No entities extracted yet</h2>
          <p>Nothing has been extracted for this crawl. Crawls embedded before entity extraction was added need the entity backfill before any people or organisations appear here.</p>
        </section>
      ) : (
        <>
          <section className="panel result-panel">
            <div className="panel-header">
              <div>
                <h2>{graph.total_nodes} entities &middot; {graph.total_edges} edges</h2>
                <p>{people.length} people &middot; {organisations.length} organisations{other.length > 0 ? ` &middot; ${other.length} other` : ''}</p>
              </div>
            </div>
            {people.length > 0 && (
              <div className="detail-list">
                <h3>People</h3>
                {people.map((entity) => (
                  <div key={entity.id} className="detail-row"><span>{entity.name}</span><span>{entity.mention_count} mention{entity.mention_count === 1 ? '' : 's'}{entity.source ? ` &middot; ${entity.source}` : ''}</span></div>
                ))}
              </div>
            )}
            {organisations.length > 0 && (
              <div className="detail-list">
                <h3>Organisations</h3>
                {organisations.map((entity) => (
                  <div key={entity.id} className="detail-row"><span>{entity.name}</span><span>{entity.mention_count} mention{entity.mention_count === 1 ? '' : 's'}{entity.source ? ` &middot; ${entity.source}` : ''}</span></div>
                ))}
              </div>
            )}
            {other.length > 0 && (
              <div className="detail-list">
                <h3>Other</h3>
                {other.map((entity) => (
                  <div key={entity.id} className="detail-row"><span>{entity.name}</span><span>{entity.label} &middot; {entity.mention_count} mention{entity.mention_count === 1 ? '' : 's'}</span></div>
                ))}
              </div>
            )}
          </section>

          <section className="panel result-panel">
            <div className="panel-header">
              <div>
                <h2>Edges</h2>
                <p>How the entities relate to each other in the crawled pages.</p>
              </div>
            </div>
            {graph.edges.length === 0 && (
              <div className="empty-row">No edges between entities have been recorded yet.</div>
            )}
            {graph.edges.map((edge, index) => (
              <div key={`${edge.source}-${edge.target}-${index}`} className="detail-row">
                <span>{edge.source} &rarr; {edge.target}</span>
                <span>{edge.relation}{edge.role ? ` &middot; ${edge.role}` : ''} &middot; weight {edge.weight}</span>
              </div>
            ))}
          </section>
        </>
      )}
    </div>
  );
}
