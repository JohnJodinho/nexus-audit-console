/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../auth';
import { RetrievePage } from './RetrievePage';
import { login, retrieveChunks } from '../api/client';

vi.mock('../api/client', () => {
  class ApiError extends Error {
    status: number;
    userMessage: string;
    requestId?: string;
    constructor(message: string, status = 0) {
      super(message);
      this.name = 'ApiError';
      this.status = status;
      this.userMessage = message;
    }
  }
  return {
    ApiError,
    retrieveChunks: vi.fn(),
    login: vi.fn(),
  };
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

function SignInButton() {
  const { signIn } = useAuth();
  return <button type="button" onClick={() => void signIn('operator', 'secret')}>sign in</button>;
}

function renderRetrieve() {
  return render(
    <MemoryRouter initialEntries={['/crawls/c1/retrieve']}>
      <AuthProvider>
        <SignInButton />
        <Routes>
          <Route path="/crawls/:crawlId/retrieve" element={<RetrievePage />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

const retrieveResponse = {
  data: {
    query: 'business mission purpose',
    crawl_id: 'c1',
    retrieval_mode: 'hybrid',
    embeddings_available: true,
    reranked: true,
    total_candidates: 50,
    results: [
      { chunk_id: 11461, page_id: 764, url: 'https://www.zibeh.ng/', title: null, heading_path: ['Welcome to ZIT'], breadcrumb: 'Welcome to ZIT', snippet: 'Welcome to ZIT', start_offset: 0, end_offset: 100, bm25_rank: 1, vector_rank: 2, rrf_score: 0.03, rerank_score: 4.54 },
      { chunk_id: 11489, page_id: 765, url: 'https://www.zibeh.ng/about', title: null, heading_path: ['About'], breadcrumb: 'About', snippet: 'About ZIT', start_offset: 0, end_offset: 80, bm25_rank: 3, vector_rank: 1, rrf_score: 0.02, rerank_score: 1.2 },
    ],
    reason: null,
  },
  traceId: 'trace-ret-456',
};

describe('RetrievePage', () => {
  beforeEach(() => {
    vi.mocked(login).mockResolvedValue({ access_token: 'tok-123' });
  });

  it('retrieves chunks and shows their scores with the trace ID', async () => {
    vi.mocked(retrieveChunks).mockResolvedValue(retrieveResponse);
    renderRetrieve();
    fireEvent.click(screen.getByText('sign in'));
    expect(await screen.findByLabelText('Retrieval query')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Retrieval query'), { target: { value: 'business mission purpose' } });
    fireEvent.click(screen.getByRole('button', { name: 'Retrieve' }));
    expect(await screen.findByText('2 chunks')).toBeTruthy();
    expect(screen.getByText('Welcome to ZIT')).toBeTruthy();
    expect(screen.getByText('trace-ret-456')).toBeTruthy();
    expect(screen.getByText(/rerank 4.54/)).toBeTruthy();
    expect(vi.mocked(retrieveChunks)).toHaveBeenCalledWith('tok-123', 'c1', 'business mission purpose', 10, true, expect.any(Function));
  });

  it('shows the reason when a retrieval leg degrades', async () => {
    vi.mocked(retrieveChunks).mockResolvedValue({
      ...retrieveResponse,
      data: {
        ...retrieveResponse.data,
        reranked: false,
        reason: { code: 'reranker_too_many_tokens', detail: 'Reranker rejected the request (too_many_tokens), keeping fused order.' },
      },
    });
    renderRetrieve();
    fireEvent.click(screen.getByText('sign in'));
    expect(await screen.findByLabelText('Retrieval query')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Retrieval query'), { target: { value: 'business mission purpose' } });
    fireEvent.click(screen.getByRole('button', { name: 'Retrieve' }));
    expect(await screen.findByText(/reranker_too_many_tokens/)).toBeTruthy();
  });

  it('shows an error state when the API call fails', async () => {
    vi.mocked(retrieveChunks).mockRejectedValue(new Error('The API could not be reached.'));
    renderRetrieve();
    fireEvent.click(screen.getByText('sign in'));
    expect(await screen.findByLabelText('Retrieval query')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Retrieval query'), { target: { value: 'business mission purpose' } });
    fireEvent.click(screen.getByRole('button', { name: 'Retrieve' }));
    expect(await screen.findByText('Request failed')).toBeTruthy();
  });
});
