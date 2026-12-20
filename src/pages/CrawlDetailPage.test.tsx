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
