/* eslint-disable react-refresh/only-export-components */
import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { login } from './api/client';

export const SESSION_EXPIRED_MESSAGE = 'Session expired — please sign in again.';

type AuthContextValue = {
  token: string | null;
  loginError: string | null;
  isSigningIn: boolean;
  /** Set when a 401 ended the session; shown on the login page. Memory-only, like the token. */
  sessionNotice: string | null;
  signIn: (username: string, password: string) => Promise<boolean>;
  signOut: () => void;
  /** 401 path: clears the token and records the expired-session notice. */
  signOutExpired: () => void;
  clearSessionNotice: () => void;
};

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [token, setToken] = useState<string | null>(null);
  const [loginError, setLoginError] = useState<string | null>(null);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);

  const signIn = useCallback(async (username: string, password: string) => {
    setIsSigningIn(true);
    setLoginError(null);
    try {
      const response = await login(username, password);
      setToken(response.access_token);
      setSessionNotice(null);
      return true;
    } catch (error) {
      setLoginError(error instanceof Error ? error.message : 'Sign-in failed. Try again.');
      return false;
    } finally {
      setIsSigningIn(false);
    }
  }, []);

  const signOut = useCallback(() => {
    setToken(null);
    setSessionNotice(null);
  }, []);
  const signOutExpired = useCallback(() => {
    setToken(null);
    setSessionNotice(SESSION_EXPIRED_MESSAGE);
  }, []);
  const clearSessionNotice = useCallback(() => setSessionNotice(null), []);
  const value = useMemo(
    () => ({ token, loginError, isSigningIn, sessionNotice, signIn, signOut, signOutExpired, clearSessionNotice }),
    [token, loginError, isSigningIn, sessionNotice, signIn, signOut, signOutExpired, clearSessionNotice],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
}
