/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from '../auth';
import { EntityGraphPage } from './EntityGraphPage';
import { getEntityGraph, listEntities, login } from '../api/client';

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
    getEntityGraph: vi.fn(),
    listEntities: vi.fn(),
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

function renderEntities() {
  return render(
    <MemoryRouter initialEntries={['/crawls/c1/entities']}>
      <AuthProvider>
        <SignInButton />
        <Routes>
          <Route path="/crawls/:crawlId/entities" element={<EntityGraphPage />} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

const graphResponse = {
  crawl_id: 'c1',
  total_nodes: 2,
  total_edges: 1,
  nodes: [
    { id: 1, name: 'Ernest Obagboye', label: 'PERSON', source: 'ner', mention_count: 4 },
    { id: 2, name: 'Zibeh Institute of Technology', label: 'ORG', source: 'ner', mention_count: 9 },
  ],
  edges: [
    { source: 'Ernest Obagboye', source_label: 'PERSON', target: 'Zibeh Institute of Technology', target_label: 'ORG', relation: 'has_role', role: 'Chief Operating Officer', weight: 2, chunk_id: 11649, page_id: 770 },
  ],
};

const listResponse = {
  crawl_id: 'c1',
  total_entities: 2,
  entities: graphResponse.nodes,
};

describe('EntityGraphPage', () => {
  beforeEach(() => {
    vi.mocked(login).mockResolvedValue({ access_token: 'tok-123' });
  });

  it('shows people, organisations and edges', async () => {
    vi.mocked(getEntityGraph).mockResolvedValue(graphResponse);
    vi.mocked(listEntities).mockResolvedValue(listResponse);
    renderEntities();
    fireEvent.click(screen.getByText('sign in'));
    expect(await screen.findByText('Entity graph')).toBeTruthy();
    expect(await screen.findByText('Ernest Obagboye')).toBeTruthy();
    expect(screen.getByText('Zibeh Institute of Technology')).toBeTruthy();
    expect(screen.getByText('People')).toBeTruthy();
    expect(screen.getByText('Organisations')).toBeTruthy();
    expect(screen.getByText(/has_role/)).toBeTruthy();
    expect(screen.getByText(/Chief Operating Officer/)).toBeTruthy();
  });

  it('shows an empty state when no entities have been extracted', async () => {
    vi.mocked(getEntityGraph).mockResolvedValue({ crawl_id: 'c1', total_nodes: 0, total_edges: 0, nodes: [], edges: [] });
    vi.mocked(listEntities).mockResolvedValue({ crawl_id: 'c1', total_entities: 0, entities: [] });
    renderEntities();
    fireEvent.click(screen.getByText('sign in'));
    expect(await screen.findByText('No entities extracted yet')).toBeTruthy();
  });

  it('shows an error state when the API call fails', async () => {
    vi.mocked(getEntityGraph).mockRejectedValue(new Error('The API could not be reached.'));
    vi.mocked(listEntities).mockResolvedValue(listResponse);
    renderEntities();
    fireEvent.click(screen.getByText('sign in'));
    expect(await screen.findByText('Request failed')).toBeTruthy();
  });
});
