import { useCallback, useEffect, useState } from 'react';
import { checkBackendHealth, type BackendHealth } from './health';

/**
 * Backend-health polling (C-9 / L1). Checks on mount, re-checks every 60 s,
 * on network reconnect and when the tab becomes visible again.
 */
export function useBackendHealth() {
  const [health, setHealth] = useState<BackendHealth | null>(null);
  const refresh = useCallback(async () => {
    setHealth(await checkBackendHealth());
  }, []);
  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => { void refresh(); }, 60000);
    const onOnline = () => { void refresh(); };
    const onVisibility = () => { if (!document.hidden) void refresh(); };
    window.addEventListener('online', onOnline);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('online', onOnline);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [refresh]);
  return { health, refresh };
}
