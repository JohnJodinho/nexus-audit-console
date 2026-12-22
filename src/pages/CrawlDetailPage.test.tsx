/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../auth';
import { CrawlDetailPage } from './CrawlDetailPage';
import { getCrawl, getCrawlStatus, login } from '../api/client';

vi.mock('../api/client', () => ({
  exportCrawl: vi.fn(),
  getCrawl: vi.fn(),
  getCrawlStatus: vi.fn(),
  request: vi.fn(),
  login: vi.fn(),
}));

vi.mock('../api/use-crawl-event-stream', () => ({
  useCrawlEventStream: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function SignInButton() {
  const { signIn } = useAuth();
  return <button type="button" onClick={() => void signIn('operator', 'secret')}>sign in</button>;
}

function renderDetail() {
  return render(
    <MemoryRouter initialEntries={['/crawls/c1']}>
      <AuthProvider>
        <SignInButton />
        <Routes>
          <Route path="/crawls/:crawlId" element={<CrawlDetailPage />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

async function openDetail() {
  renderDetail();
  fireEvent.click(screen.getByText('sign in'));
  expect(await screen.findByText('Crawl detail')).toBeTruthy();
}

describe('CrawlDetailPage progress display (N2 follow-up)', () => {
  beforeEach(() => {
    vi.mocked(login).mockResolvedValue({ access_token: 'tok-123' });
    // The crawl record itself carries no progress estimate — that comes
    // from the status endpoint, exactly as in the live bug.
    vi.mocked(getCrawl).mockResolvedValue({
      id: 'c1',
      target_url: 'https://jouledynamics.me',
      target_domain: 'jouledynamics.me',
      status: 'running',
      pages_processed: 2,
      pages_discovered: 0,
      pages_failed: 0,
    });
  });

  // Live bug, 20 Dec 2026 ~18:18 WAT (crawl 3f147804…, jouledynamics.me):
  // while Running, the console showed "2 processed of 0 discovered" and
  // "PROGRESS UNAVAILABLE" at 13%, even though processing was advancing.
  it('never shows UNAVAILABLE or "of 0 discovered" for a running crawl', async () => {
    vi.mocked(getCrawlStatus).mockResolvedValue({
      crawl_id: 'c1',
      status: 'running',
      pages_discovered: 0,
      pages_processed: 2,
      pages_failed: 0,
      findings_count: 0,
      progress: 0.13,
      next_recommended_action: 'wait',
      discovery_complete: false,
      elapsed_seconds: 60,
    });
    await openDetail();

    expect(await screen.findByText('Discovering…')).toBeTruthy();
    expect(screen.getByText('2 processed')).toBeTruthy();
    expect(screen.queryByText(/unavailable/i)).toBeNull();
    expect(screen.queryByText(/of 0 discovered/)).toBeNull();
    expect(screen.getByRole('progressbar').getAttribute('aria-valuenow')).toBe('13');
  });

  it('shows "discovered so far" while discovery is incomplete', async () => {
    vi.mocked(getCrawlStatus).mockResolvedValue({
      crawl_id: 'c1',
      status: 'running',
      pages_discovered: 6,
      pages_processed: 2,
      pages_failed: 0,
      findings_count: 0,
      progress: 0.13,
      next_recommended_action: 'wait',
      discovery_complete: false,
      elapsed_seconds: 60,
    });
    await openDetail();

    expect(await screen.findByText('Discovering…')).toBeTruthy();
    expect(screen.getByText('2 processed · 6 discovered so far')).toBeTruthy();
    expect(screen.queryByText('2 processed of 6 discovered')).toBeNull();
  });

  it('shows "N of M discovered" once discovery is complete', async () => {
    vi.mocked(getCrawlStatus).mockResolvedValue({
      crawl_id: 'c1',
      status: 'running',
      pages_discovered: 6,
      pages_processed: 2,
      pages_failed: 0,
      findings_count: 0,
      progress: 0.4,
      next_recommended_action: 'wait',
      discovery_complete: true,
      elapsed_seconds: 120,
    });
    await openDetail();

    expect(await screen.findByText('Estimated progress')).toBeTruthy();
    expect(screen.getByText('2 processed of 6 discovered')).toBeTruthy();
  });
});

describe('CrawlDetailPage exclusion accounting (N5)', () => {
  beforeEach(() => {
    vi.mocked(login).mockResolvedValue({ access_token: 'token', token_type: 'Bearer', expires_in: 3600 });
    vi.mocked(getCrawl).mockResolvedValue({
      id: 'c1',
      target_url: 'https://www.zibeh.ng',
      target_domain: 'www.zibeh.ng',
      status: 'finished',
      pages_processed: 70,
      pages_discovered: 117,
      pages_failed: 2,
    });
  });

  // Live bug, 20 Dec 2026 (crawl ce7f34b3…, www.zibeh.ng): 45 depth-dropped
  // URLs sat in "queued" on a finished crawl, so the console showed 117
  // discovered with only 70 processed and 2 failed and 45 unaccounted for.
  it('shows excluded URLs with their reason and a clean queue on a finished crawl', async () => {
    vi.mocked(getCrawlStatus).mockResolvedValue({
      crawl_id: 'c1',
      status: 'finished',
      pages_discovered: 117,
      pages_processed: 70,
      pages_failed: 2,
      findings_count: 414,
      progress: 1,
      next_recommended_action: 'retrieve',
      discovery_complete: true,
      elapsed_seconds: 1700,
      pages_excluded: 45,
      excluded_by_reason: { MAX_DEPTH_REACHED: 45 },
      pages_queued: 0,
    });
    await openDetail();

    const excluded = screen.getByText('Pages excluded').closest('article');
    expect(excluded?.textContent).toContain('45');
    expect(excluded?.textContent).toContain('depth limit: 45');
    const queued = screen.getByText('Still queued').closest('article');
    expect(queued?.textContent).toContain('0');
  });
});
