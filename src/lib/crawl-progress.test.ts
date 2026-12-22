import { describe, expect, it } from 'vitest';
import { crawlProgress, excludedReasonsLabel, isDiscoveryComplete, processedPagesLabel, progressLabel } from './crawl-progress';

describe('crawl progress', () => {
  it('does not report completion for an active crawl estimate of 100%', () => {
    expect(crawlProgress({ id: '1', target_url: 'https://example.com', status: 'running', progress: 1 })).toBe(0.99);
  });

  it('reports completion only for successful terminal statuses', () => {
    expect(crawlProgress({ id: '1', target_url: 'https://example.com', status: 'completed' })).toBe(1);
    expect(progressLabel({ id: '1', target_url: 'https://example.com', status: 'finished' })).toBe('Complete');
  });

  // Live bug, 20 Dec 2026 ~18:18 WAT (crawl 3f147804…): while Running, the
  // console showed "2 processed of 0 discovered" and "PROGRESS UNAVAILABLE"
  // at 13%, even though processing was advancing.
  it('never says unavailable while a crawl is actively processing', () => {
    const liveBug = { id: '1', target_url: 'https://example.com', status: 'running', progress: 0.13, pages_processed: 2, pages_discovered: 0, discovery_complete: false };
    expect(progressLabel(liveBug)).toBe('Discovering…');
    expect(progressLabel(liveBug)).not.toMatch(/unavailable/i);
    expect(crawlProgress(liveBug)).toBe(0.13);
  });

  it('never renders "N processed of 0 discovered" while discovery is running', () => {
    const liveBug = { id: '1', target_url: 'https://example.com', status: 'running', pages_processed: 2, pages_discovered: 0, discovery_complete: false };
    expect(processedPagesLabel(liveBug)).toBe('2 processed');
    expect(processedPagesLabel(liveBug)).not.toContain('of 0 discovered');
  });

  it('renders a running count as "discovered so far" while discovery is incomplete', () => {
    const discovering = { id: '1', target_url: 'https://example.com', status: 'running', progress: 0.13, pages_processed: 2, pages_discovered: 6, discovery_complete: false };
    expect(processedPagesLabel(discovering)).toBe('2 processed · 6 discovered so far');
    expect(processedPagesLabel(discovering)).not.toContain(' of 6 discovered');
    expect(progressLabel(discovering)).toBe('Discovering…');
    expect(isDiscoveryComplete(discovering)).toBe(false);
  });

  it('renders "N of M discovered" only once discovery is complete', () => {
    const complete = { id: '1', target_url: 'https://example.com', status: 'running', progress: 0.4, pages_processed: 2, pages_discovered: 6, discovery_complete: true };
    expect(processedPagesLabel(complete)).toBe('2 processed of 6 discovered');
    expect(progressLabel(complete)).toBe('Estimated progress');
    expect(isDiscoveryComplete(complete)).toBe(true);
  });

  it('treats a terminal status as discovery-complete even without the flag', () => {
    const finished = { id: '1', target_url: 'https://example.com', status: 'finished', progress: 1, pages_processed: 6, pages_discovered: 6 };
    expect(processedPagesLabel(finished)).toBe('6 processed of 6 discovered');
    expect(progressLabel(finished)).toBe('Complete');
    expect(isDiscoveryComplete(finished)).toBe(true);
  });

  it('treats a missing discovery flag on an active crawl as still discovering', () => {
    const legacy = { id: '1', target_url: 'https://example.com', status: 'running', progress: 0.2, pages_processed: 1, pages_discovered: 3 };
    expect(processedPagesLabel(legacy)).toBe('1 processed · 3 discovered so far');
    expect(progressLabel(legacy)).toBe('Discovering…');
  });

  it('labels a queued crawl as waiting to start', () => {
    const queued = { id: '1', target_url: 'https://example.com', status: 'queued', progress: 0, pages_processed: 0, pages_discovered: 0, discovery_complete: false };
    expect(progressLabel(queued)).toBe('Waiting to start');
    expect(processedPagesLabel(queued)).toBe('0 processed');
  });

  it('waits for page counts when none have arrived yet', () => {
    expect(processedPagesLabel({ id: '1', target_url: 'https://example.com', status: 'running' })).toBe('Waiting for page counts');
  });

  // N5, live 20 Dec 2026 (crawl ce7f34b3…, www.zibeh.ng): 45 depth-dropped
  // URLs sat in "queued" on a finished crawl because no code path ever
  // moved them to a terminal state. Excluded URLs now have their own
  // bucket, and the label accounts for them instead of hiding them.
  it('appends the excluded count to the finished label', () => {
    const finished = { id: '1', target_url: 'https://example.com', status: 'finished', progress: 1, pages_processed: 70, pages_discovered: 117, pages_failed: 2, pages_excluded: 45, excluded_by_reason: { MAX_DEPTH_REACHED: 45 }, pages_queued: 0, discovery_complete: true };
    expect(processedPagesLabel(finished)).toBe('70 processed of 117 discovered · 45 excluded');
    expect(processedPagesLabel(finished)).not.toContain('still queued');
  });

  it('appends excluded and still-queued counts while discovering', () => {
    const discovering = { id: '1', target_url: 'https://example.com', status: 'running', progress: 0.13, pages_processed: 2, pages_discovered: 6, pages_excluded: 1, pages_queued: 3, discovery_complete: false };
    expect(processedPagesLabel(discovering)).toBe('2 processed · 6 discovered so far · 1 excluded · 3 still queued');
  });

  it('shows no suffix when nothing is excluded or waiting', () => {
    const clean = { id: '1', target_url: 'https://example.com', status: 'finished', progress: 1, pages_processed: 6, pages_discovered: 6, pages_excluded: 0, pages_queued: 0 };
    expect(processedPagesLabel(clean)).toBe('6 processed of 6 discovered');
  });

  it('turns exclusion reasons into plain words', () => {
    expect(excludedReasonsLabel({ id: '1', target_url: 'https://example.com', status: 'finished', excluded_by_reason: { MAX_DEPTH_REACHED: 45 } })).toBe('depth limit: 45');
    expect(excludedReasonsLabel({ id: '1', target_url: 'https://example.com', status: 'finished', excluded_by_reason: { MAX_DEPTH_REACHED: 45, MAX_PAGES_REACHED: 3 } })).toBe('depth limit: 45, page budget: 3');
    expect(excludedReasonsLabel({ id: '1', target_url: 'https://example.com', status: 'finished', excluded_by_reason: { SOMETHING_NEW: 2 } })).toBe('SOMETHING_NEW: 2');
    expect(excludedReasonsLabel({ id: '1', target_url: 'https://example.com', status: 'finished' })).toBe('');
    expect(excludedReasonsLabel({ id: '1', target_url: 'https://example.com', status: 'finished', excluded_by_reason: {} })).toBe('');
  });
});
