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
  let base: string;
  if (isDiscoveryComplete(crawl) && typeof discovered === 'number') {
    base = `${crawl.pages_processed} processed of ${discovered} discovered`;
  } else if (typeof discovered === 'number' && discovered > 0) {
    // Discovery still running: a running count, never "N of M", and never
    // "of 0 discovered" while processing is advancing.
    base = `${crawl.pages_processed} processed · ${discovered} discovered so far`;
  } else {
    base = `${crawl.pages_processed} processed`;
  }
  // Excluded URLs are accounted in their own bucket (N5), never hidden
  // inside queued; still-queued URLs are shown only when any remain, so a
  // finished crawl with a clean queue reads without noise.
  const parts = [base];
  if (typeof crawl.pages_excluded === 'number' && crawl.pages_excluded > 0) {
    parts.push(`${crawl.pages_excluded} excluded`);
  }
  if (typeof crawl.pages_queued === 'number' && crawl.pages_queued > 0) {
    parts.push(`${crawl.pages_queued} still queued`);
  }
  return parts.join(' · ');
}

/**
 * Human-readable breakdown of why URLs were excluded, e.g.
 * "depth limit: 45" or "depth limit: 45, page budget: 3". Unknown reason
 * codes are shown as-is so a new reason is never silently dropped.
 */
export function excludedReasonsLabel(crawl: CrawlListItem) {
  const byReason = crawl.excluded_by_reason;
  if (!byReason) return '';
  const words: Record<string, string> = {
    MAX_DEPTH_REACHED: 'depth limit',
    MAX_PAGES_REACHED: 'page budget',
    MAX_PAGES_PER_RUN_REACHED: 'per-run cap',
    URL_PATTERN_EXCLUDED: 'pattern',
  };
  return Object.entries(byReason)
    .filter(([, count]) => typeof count === 'number' && count > 0)
    .map(([reason, count]) => `${words[reason] ?? reason}: ${count}`)
    .join(', ');
}
