/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../auth';
import { AskPage } from './AskPage';
import { askQuestion, login } from '../api/client';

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
    askQuestion: vi.fn(),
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

function renderAsk() {
  return render(
    <MemoryRouter initialEntries={['/crawls/c1/ask']}>
      <AuthProvider>
        <SignInButton />
        <Routes>
          <Route path="/crawls/:crawlId/ask" element={<AskPage />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

const answeredResponse = {
  answer: 'ZIT teaches practical tech skills.',
  answered: true,
  crawl_id: 'c1',
  embeddings_available: true,
  enriched: true,
  evidence: [
    { rank: 1, chunk_id: 11461, page_id: 764, url: 'https://www.zibeh.ng/', title: null, heading_path: ['Welcome to ZIT'], snippet: 'Welcome to ZIT', rerank_score: 4.54 },
  ],
  hops: [],
  llm_status: { status: 'ok', model: 'openai/gpt-oss-20b' },
  multi_hop: false,
  named_entities: [],
  question: 'What is this business about?',
  reranked: true,
  retrieval_mode: 'hybrid',
  route: 'single_hop',
  trace_id: 'trace-abc-123',
  verdict: 'answered',
  reason: null,
};

describe('AskPage', () => {
  beforeEach(() => {
    vi.mocked(login).mockResolvedValue({ access_token: 'tok-123' });
  });

  it('asks a question and shows the answer with its trace ID', async () => {
    vi.mocked(askQuestion).mockResolvedValue(answeredResponse);
    renderAsk();
    fireEvent.click(screen.getByText('sign in'));
    expect(await screen.findByLabelText('Question')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'What is this business about?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('ZIT teaches practical tech skills.')).toBeTruthy();
    expect(screen.getByText('trace-abc-123')).toBeTruthy();
    expect(screen.getByText('Answered')).toBeTruthy();
    expect(vi.mocked(askQuestion)).toHaveBeenCalledWith('tok-123', 'c1', 'What is this business about?', true, expect.any(Function));
  });

  it('shows the reason when the question is not covered', async () => {
    vi.mocked(askQuestion).mockResolvedValue({
      ...answeredResponse,
      answer: null,
      answered: false,
      verdict: 'not_stated',
      evidence: [],
      reason: { code: 'not_covered', detail: 'No retrieved chunk scored above the coverage threshold.' },
    });
    renderAsk();
    fireEvent.click(screen.getByText('sign in'));
    expect(await screen.findByLabelText('Question')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'What is the airspeed of a swallow?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('Not stated')).toBeTruthy();
    expect(await screen.findByText(/not_covered/)).toBeTruthy();
  });

  it('shows an error state when the API call fails', async () => {
    vi.mocked(askQuestion).mockRejectedValue(new Error('The API could not be reached.'));
    renderAsk();
    fireEvent.click(screen.getByText('sign in'));
    expect(await screen.findByLabelText('Question')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Question'), { target: { value: 'What is this business about?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Ask' }));
    expect(await screen.findByText('Request failed')).toBeTruthy();
  });
});
