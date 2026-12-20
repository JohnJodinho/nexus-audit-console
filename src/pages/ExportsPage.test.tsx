/** @vitest-environment jsdom */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../auth';
import { ExportsPage } from './ExportsPage';
import { createExport, getExportStatus, login } from '../api/client';

vi.mock('../api/client', () => ({
  createExport: vi.fn(),
  createExportPreview: vi.fn(),
  getExportStatus: vi.fn(),
  getExportPreviewStatus: vi.fn(),
  cancelExport: vi.fn(),
  cancelExportPreview: vi.fn(),
  downloadExport: vi.fn(),
  login: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function SignInButton() {
  const { signIn } = useAuth();
  return <button type="button" onClick={() => void signIn('operator', 'secret')}>sign in</button>;
}

function renderExports() {
  return render(
    <MemoryRouter initialEntries={['/crawls/c1/exports']}>
      <AuthProvider>
        <SignInButton />
        <Routes>
          <Route path="/crawls/:crawlId/exports" element={<ExportsPage />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('ExportsPage polling (P1-7)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.mocked(login).mockResolvedValue({ access_token: 'tok-123' });
    vi.mocked(createExport).mockResolvedValue({ job_id: 'exp-1', crawl_id: 'c1', status: 'processing' });
  });

  it('shows an error state after repeated poll failures, stops polling, and Retry reloads', async () => {
    vi.mocked(getExportStatus).mockRejectedValue(new Error('Export status failed'));
    renderExports();

    // Sign in so the page loads, then start an export.
    fireEvent.click(screen.getByText('sign in'));
    expect(await screen.findByText('Create archive')).toBeTruthy();
    fireEvent.click(screen.getByText('Create archive'));
    expect(await screen.findByText('Loading authoritative API data…')).toBeTruthy();

    // Three failed 3 s polls: the poller gives up and the error state appears.
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    await act(async () => { await vi.advanceTimersByTimeAsync(3000); });
    expect(vi.mocked(getExportStatus)).toHaveBeenCalledTimes(3);
    expect(await screen.findByText(/polling failed repeatedly/)).toBeTruthy();

    // Polling has stopped: advancing further schedules no more polls.
    await act(async () => { await vi.advanceTimersByTimeAsync(9000); });
    expect(vi.mocked(getExportStatus)).toHaveBeenCalledTimes(3);

    // Retry reloads the job status.
    fireEvent.click(screen.getByText('Retry'));
    await act(async () => { await vi.advanceTimersByTimeAsync(0); });
    expect(vi.mocked(getExportStatus)).toHaveBeenCalledTimes(4);
  }, 20000);
});
