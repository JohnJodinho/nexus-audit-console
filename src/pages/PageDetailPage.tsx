import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { getPageDetail, getPageLinks, getPageMetadata } from '../api/client';
import type { PageDetailResponse, PageLinksResponse, PageMetadataResponse } from '../api/types';
import { useAuth } from '../auth';
import { ApiErrorState } from '../components/feedback/ApiErrorState';
import { ErrorState, LoadingState } from '../components/feedback/States';
import { formatDate } from '../lib/format';

type View = 'overview' | 'links' | 'metadata' | 'findings' | 'raw';

export function PageDetailPage() {
  const { crawlId = '', pageId = '' } = useParams();
  const { token, signOutExpired } = useAuth();
  const [detail, setDetail] = useState<PageDetailResponse | null>(null);
  const [links, setLinks] = useState<PageLinksResponse | null>(null);
  const [metadata, setMetadata] = useState<PageMetadataResponse | null>(null);
  const [view, setView] = useState<View>('overview');
  const [error, setError] = useState<unknown>(null);
  const [tabError, setTabError] = useState('');

  const loadDetail = useCallback(async () => {
    if (!token) return;
    setError(null);
    try { setDetail(await getPageDetail(token, crawlId, Number(pageId), signOutExpired)); }
    catch (value) { setError(value); }
  }, [crawlId, pageId, signOutExpired, token]);
  useEffect(() => { void loadDetail(); }, [loadDetail]);

  // Links and metadata load lazily on first visit to their tab.
  useEffect(() => {
    if (!token || view !== 'links' || links) return;
    setTabError('');
    getPageLinks(token, crawlId, Number(pageId), undefined, signOutExpired)
      .then(setLinks)
      .catch((value: unknown) => setTabError(value instanceof Error ? value.message : 'Unable to load links.'));
  }, [crawlId, links, pageId, signOutExpired, token, view]);
  useEffect(() => {
    if (!token || view !== 'metadata' || metadata) return;
    setTabError('');
    getPageMetadata(token, crawlId, Number(pageId), signOutExpired)
      .then(setMetadata)
      .catch((value: unknown) => setTabError(value instanceof Error ? value.message : 'Unable to load metadata.'));
  }, [crawlId, metadata, pageId, signOutExpired, token, view]);

  if (error) return <ApiErrorState error={error} onRetry={() => void loadDetail()} />;
  if (detail === null) return <LoadingState />;
  const page = detail.page;
  const findings = detail.findings ?? [];
  const rawPayload = view === 'links' ? links : view === 'metadata' ? metadata : detail;
  return <div className="space-stack"><Link to={`/crawls/${crawlId}/pages`} className="back-link"><ArrowLeft size={15} />Back to pages</Link><div className="page-heading"><div><div className="eyebrow">Page {pageId}</div><h1>Page inspection</h1><p className="mono-text">{page.url}</p></div></div><div className="tab-row">{(['overview', 'links', 'metadata', 'findings', 'raw'] as View[]).map((tab) => <button className={view === tab ? 'tab-button tab-active' : 'tab-button'} key={tab} onClick={() => setView(tab)}>{tab === 'raw' ? 'Raw' : tab[0].toUpperCase() + tab.slice(1)}</button>)}<Link className="button button-quiet" to={`/crawls/${crawlId}/pages/${pageId}/content`}>View content</Link></div>{tabError && <ErrorState message={tabError} onRetry={() => { setTabError(''); if (view === 'links') setLinks(null); if (view === 'metadata') setMetadata(null); }} />}{view === 'overview' && <OverviewPanel page={page} findingsCount={findings.length} />}{view === 'links' && (links ? <LinksPanel links={links} /> : <LoadingState />)}{view === 'metadata' && (metadata ? <MetadataPanel metadata={metadata} /> : <LoadingState />)}{view === 'findings' && <FindingsPanel findings={findings} />}{view === 'raw' && <section className="panel result-panel"><pre className="json-output">{JSON.stringify(rawPayload, null, 2)}</pre></section>}</div>;
}

function OverviewPanel({ page, findingsCount }: { page: PageDetailResponse['page']; findingsCount: number }) {
  const rows: Array<[string, string]> = [
    ['URL', page.url],
    ['Canonical URL', page.canonical_url ?? '—'],
    ['Path', page.path ?? '—'],
    ['Status code', String(page.status_code ?? '—')],
    ['Fetched', formatDate(page.fetched_at)],
    ['Markdown size', page.markdown_byte_size ? `${page.markdown_byte_size} bytes` : '—'],
    ['Markdown tokens', page.markdown_token_count ? String(page.markdown_token_count) : '—'],
    ['Extraction methods', (page.extraction_methods ?? []).join(', ') || '—'],
    ['Screenshot', page.screenshot_file_id ? 'Available' : 'Not captured'],
    ['Findings on this page', String(findingsCount)],
  ];
  return <section className="panel result-panel"><dl className="detail-list">{rows.map(([label, value]) => <div className="detail-row" key={label}><dt>{label}</dt><dd className="mono-text">{value}</dd></div>)}</dl>{page.summary && <div className="detail-summary"><h2>Summary</h2><p>{page.summary}</p></div>}{page.contacts && page.contacts.length > 0 && <div className="detail-summary"><h2>Contacts</h2><ul>{page.contacts.map((contact, index) => <li key={index}><strong>{contact.kind}:</strong> {contact.value}</li>)}</ul></div>}</section>;
}

function LinksPanel({ links }: { links: PageLinksResponse }) {
  return <section className="panel result-panel"><div className="panel-header"><div><h2>Links</h2><p>{links.counts.incoming} incoming · {links.counts.outgoing} outgoing</p></div></div><LinkList title="Outgoing links" items={links.outgoing} empty="No outgoing links recorded for this page." /><LinkList title="Incoming links" items={links.incoming} empty="No incoming links recorded for this page." /></section>;
}

function LinkList({ title, items, empty }: { title: string; items: PageLinksResponse['outgoing']; empty: string }) {
  return <div className="link-group"><h3>{title} ({items.length})</h3>{items.length === 0 ? <p className="muted-text">{empty}</p> : <ul className="link-list">{items.map((item, index) => <li key={index}><span className="mono-text">{item.url}</span>{item.link_text && <span className="link-text">“{item.link_text}”</span>}{typeof item.is_internal === 'boolean' && <span className="link-badge">{item.is_internal ? 'internal' : 'external'}</span>}</li>)}</ul>}</div>;
}

function MetadataPanel({ metadata }: { metadata: PageMetadataResponse }) {
  const formats = metadata.available_formats ?? {};
  const rows: Array<[string, string]> = [
    ['URL', metadata.url],
    ['Canonical URL', metadata.canonical_url ?? '—'],
    ['Status code', String(metadata.status_code ?? '—')],
    ['Fetched', formatDate(metadata.fetched_at)],
    ['Extraction methods', (metadata.extraction_methods ?? []).join(', ') || '—'],
    ['Markdown size', metadata.markdown_byte_size ? `${metadata.markdown_byte_size} bytes` : '—'],
    ['Screenshot', metadata.screenshot_available ? 'Available' : 'Not captured'],
    ['Formats', ['markdown', 'html', 'text'].filter((format) => formats[format as keyof typeof formats]).join(', ') || 'None'],
  ];
  const extra = metadata.metadata ?? {};
  return <section className="panel result-panel"><dl className="detail-list">{rows.map(([label, value]) => <div className="detail-row" key={label}><dt>{label}</dt><dd className="mono-text">{value}</dd></div>)}</dl>{Object.keys(extra).length > 0 && <div className="detail-summary"><h2>Page metadata</h2><dl className="detail-list">{Object.entries(extra).map(([key, value]) => <div className="detail-row" key={key}><dt>{key}</dt><dd className="mono-text">{typeof value === 'string' ? value : JSON.stringify(value)}</dd></div>)}</dl></div>}</section>;
}

function FindingsPanel({ findings }: { findings: PageDetailResponse['findings'] }) {
  if (findings.length === 0) return <section className="panel result-panel"><p className="muted-text">No findings recorded for this page.</p></section>;
  return <section className="panel result-panel"><div className="table-wrap"><table><thead><tr><th scope="col">Finding</th><th scope="col">Category</th><th scope="col">Severity</th><th scope="col">Status</th></tr></thead><tbody>{findings.map((finding) => <tr key={finding.id}><td><strong className="finding-title">{finding.title ?? finding.explanation ?? finding.description ?? finding.id}</strong><span className="finding-evidence">{finding.explanation ?? finding.description ?? ''}</span></td><td>{finding.category ?? '—'}</td><td><span className={`severity severity-${finding.severity}`}>{finding.severity ?? '—'}</span></td><td>{finding.status ?? '—'}</td></tr>)}</tbody></table></div></section>;
}
