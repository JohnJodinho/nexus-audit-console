import { appConfig } from '../config';

/**
 * Backend health check (C-9 / L1). The backend reports per-dependency status
 * on /health and exposes a /ready endpoint. Both are unauthenticated, so the
 * check runs before login and the banner is visible on the login page too.
 * A failed check never blocks login — it only surfaces the banner, and the
 * login attempt itself surfaces the backend error if the API is down.
 */

export type DependencyStatus = 'healthy' | 'down' | 'unknown';

export type BackendHealth = {
  /** False when the API could not be reached at all. */
  reachable: boolean;
  /** Overall status string from /health, e.g. "healthy" / "degraded" / "unhealthy". */
  status: string;
  /** Per-dependency status keyed by dependency name (redis, database, appwrite, ...). */
  dependencies: Record<string, DependencyStatus>;
  /** Human-readable detail for the banner, e.g. which dependency is down. */
  detail: string;
};

const HEALTHY_WORDS = new Set(['healthy', 'ok', 'up', 'ready', 'pass', 'passing']);
const DOWN_WORDS = new Set(['unhealthy', 'down', 'error', 'failed', 'fail', 'not_ready', 'not-ready', 'degraded']);

function normalizeDependencyValue(value: unknown): DependencyStatus {
  if (typeof value === 'string') {
    const word = value.toLowerCase();
    if (HEALTHY_WORDS.has(word)) return 'healthy';
    if (DOWN_WORDS.has(word)) return 'down';
    return 'unknown';
  }
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const status = typeof record.status === 'string' ? record.status.toLowerCase() : '';
    if (HEALTHY_WORDS.has(status)) return 'healthy';
    if (DOWN_WORDS.has(status)) return 'down';
    if (record.healthy === true || record.ok === true || record.available === true) return 'healthy';
    if (record.healthy === false || record.ok === false || record.available === false) return 'down';
    return 'unknown';
  }
  if (value === true) return 'healthy';
  if (value === false) return 'down';
  return 'unknown';
}

/**
 * Pure evaluation of /health (+ optional /ready) payloads. Kept pure so the
 * parsing rules are unit-testable without a network call.
 */
export function evaluateHealth(health: unknown, ready: unknown): BackendHealth {
  const dependencies: Record<string, DependencyStatus> = {};
  let status = 'unknown';

  if (health && typeof health === 'object') {
    const record = health as Record<string, unknown>;
    if (typeof record.status === 'string') status = record.status;
    const deps = record.dependencies ?? record.checks ?? record.services;
    if (deps && typeof deps === 'object' && !Array.isArray(deps)) {
      for (const [name, value] of Object.entries(deps as Record<string, unknown>)) {
        dependencies[name] = normalizeDependencyValue(value);
      }
    }
    // Flat per-dependency keys some health payloads use (e.g. { redis: "ok" }).
    for (const name of ['redis', 'database', 'supabase', 'appwrite', 'postgres', 'worker']) {
      if (name in record && !(name in dependencies)) {
        dependencies[name] = normalizeDependencyValue(record[name]);
      }
    }
  }

  // /ready is the readiness gate: a non-healthy ready payload means the API
  // cannot serve traffic even if /health answered.
  let readyDown = false;
  if (ready && typeof ready === 'object') {
    const record = ready as Record<string, unknown>;
    const readyStatus = typeof record.status === 'string' ? record.status.toLowerCase() : '';
    if (readyStatus && !HEALTHY_WORDS.has(readyStatus)) readyDown = true;
    const deps = record.dependencies ?? record.checks;
    if (deps && typeof deps === 'object' && !Array.isArray(deps)) {
      for (const [name, value] of Object.entries(deps as Record<string, unknown>)) {
        const parsed = normalizeDependencyValue(value);
        if (!(name in dependencies) || parsed !== 'unknown') dependencies[name] = parsed;
      }
    }
  }

  const down = Object.entries(dependencies)
    .filter(([, value]) => value === 'down')
    .map(([name]) => name);
  const overallDown = status.toLowerCase() === 'unhealthy' || readyDown;
  // Persist the readiness gate as a dependency so isBackendHealthy sees it.
  if (readyDown && !('ready' in dependencies)) dependencies.ready = 'down';
  const detail = down.length > 0
    ? `Dependency down: ${down.join(', ')}.`
    : overallDown
      ? 'The backend reports it is not ready.'
      : 'All reported dependencies are healthy.';
  return { reachable: true, status, dependencies, detail };
}

export function isBackendHealthy(health: BackendHealth): boolean {
  if (!health.reachable) return false;
  if (Object.values(health.dependencies).some((value) => value === 'down')) return false;
  const status = health.status.toLowerCase();
  return status === '' || status === 'unknown' || HEALTHY_WORDS.has(status);
}

async function fetchJsonWithTimeout(path: string, timeoutMs: number): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(`${appConfig.apiBaseUrl}${path}`, {
      headers: { Accept: 'application/json' },
      signal: controller.signal,
    });
    if (!response.ok) {
      const error = new Error(`Health check failed with status ${response.status}.`);
      (error as Error & { status?: number }).status = response.status;
      throw error;
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

/** One health probe: /health, plus /ready when the backend exposes it (404 = not exposed yet). */
export async function checkBackendHealth(timeoutMs = 5000): Promise<BackendHealth> {
  let healthPayload: unknown;
  try {
    healthPayload = await fetchJsonWithTimeout('/health', timeoutMs);
  } catch (error) {
    const reason = error instanceof Error ? error.message : 'The backend could not be reached.';
    return { reachable: false, status: 'unreachable', dependencies: {}, detail: reason };
  }
  let readyPayload: unknown;
  try {
    readyPayload = await fetchJsonWithTimeout('/ready', timeoutMs);
  } catch (error) {
    // /ready not exposed (404) on older backends: ignore, /health decides.
    if ((error as Error & { status?: number }).status !== 404) {
      const evaluated = evaluateHealth(healthPayload, undefined);
      return {
        ...evaluated,
        dependencies: { ...evaluated.dependencies, ready: 'down' },
        detail: `Readiness check failed: ${error instanceof Error ? error.message : 'unknown error'}`,
      };
    }
  }
  return evaluateHealth(healthPayload, readyPayload);
}
