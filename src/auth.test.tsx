/** @vitest-environment jsdom */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider, useAuth } from './auth';
import { LoginPage } from './pages/LoginPage';

afterEach(() => cleanup());

vi.mock('./api/client', () => ({
  login: vi.fn().mockResolvedValue({ access_token: 'tok-123' }),
}));

function ExpireButton() {
  const { signOutExpired } = useAuth();
  return <button type="button" onClick={signOutExpired}>expire session</button>;
}

function renderLogin() {
  return render(
    <MemoryRouter initialEntries={['/login']}>
      <AuthProvider>
        <ExpireButton />
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/crawls" element={<div>crawls page</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>,
  );
}

describe('session expiry (P2-6)', () => {
  it('shows "Session expired — please sign in again" after a 401 sign-out', () => {
    renderLogin();
    expect(screen.queryByText('Session expired — please sign in again.')).toBeNull();
    fireEvent.click(screen.getByText('expire session'));
    expect(screen.getByText('Session expired — please sign in again.')).toBeTruthy();
  });

  it('clears the notice and returns to the intended page after signing in again', async () => {
    renderLogin();
    fireEvent.click(screen.getByText('expire session'));
    expect(screen.getByText('Session expired — please sign in again.')).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Username'), { target: { value: 'operator' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'secret' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('crawls page')).toBeTruthy();
    expect(screen.queryByText('Session expired — please sign in again.')).toBeNull();
  });
});
