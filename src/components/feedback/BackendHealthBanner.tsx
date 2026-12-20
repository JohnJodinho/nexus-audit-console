import { isBackendHealthy } from '../../api/health';
import { useBackendHealth } from '../../api/use-backend-health';

/**
 * Backend-health banner (C-9 / L1). Shown on every page including the login
 * page; it never blocks login — it only reports that the backend is down and
 * crawls cannot be started right now.
 */
export function BackendHealthBanner() {
  const { health, refresh } = useBackendHealth();
  if (!health || isBackendHealthy(health)) return null;
  return (
    <div className="health-banner" role="alert">
      <strong>Nexus Audit backend is unavailable — {health.detail}</strong>
      <span>Crawls cannot be started right now.</span>
      <button className="button button-quiet" type="button" onClick={() => void refresh()}>Retry</button>
    </div>
  );
}
