import type { CrawlListItem } from '../api/types';

const successfulStatuses = new Set(['completed', 'finished']);
const terminalStatuses = new Set(['completed', 'finished', 'failed', 'cancelled']);
const activeStatuses = new Set(['queued', 'running', 'paused', 'draining', 'consolidating']);

export function isSuccessfulCrawl(status: string) {
  return successfulStatuses.has(status.toLowerCase());
}

export function isTerminalCrawl(status: string) {
  return terminalStatuses.has(status.toLowerCase());
}

/**
 * Discovery is complete — and pages_discovered may be rendered as a total —
 * only when the backend says so, or when the crawl has reached a terminal
 * status (the total is final by then). While discovery is still running,
 * pages_discovered is a running count, never a total.
 */
export function isDiscoveryComplete(crawl: CrawlListItem) {
  return crawl.discovery_complete === true || isTerminalCrawl(crawl.status);
}

export function crawlProgress(crawl: CrawlListItem) {
  if (isSuccessfulCrawl(crawl.status)) return 1;
  if (typeof crawl.progress !== 'number') return null;

  const estimate = Math.max(0, Math.min(1, crawl.progress));
  return crawl.status && estimate >= 1 ? 0.99 : estimate;
}

export function progressLabel(crawl: CrawlListItem) {
  if (isSuccessfulCrawl(crawl.status)) return 'Complete';
  const normalized = crawl.status.toLowerCase();
  if (normalized === 'queued') return 'Waiting to start';
  // While a crawl is actively processing, the bar must never read
  // "unavailable": progress comes from the API's processed / max_pages
  // estimate, which is live even while discovery is still running.
  if (activeStatuses.has(normalized)) {
    return isDiscoveryComplete(crawl) ? 'Estimated progress' : 'Discovering…';
  }
  if (typeof crawl.progress === 'number') return 'Estimated progress';
  return 'Progress unavailable';
}

export function processedPagesLabel(crawl: CrawlListItem) {
  if (typeof crawl.pages_processed !== 'number') return 'Waiting for page counts';
  const discovered = crawl.pages_discovered;
  if (isDiscoveryComplete(crawl) && typeof discovered === 'number') {
    return `${crawl.pages_processed} processed of ${discovered} discovered`;
  }
  // Discovery still running: a running count, never "N of M" — and never
  // "of 0 discovered" while processing is advancing.
  if (typeof discovered === 'number' && discovered > 0) {
    return `${crawl.pages_processed} processed · ${discovered} discovered so far`;
  }
  return `${crawl.pages_processed} processed`;
}
