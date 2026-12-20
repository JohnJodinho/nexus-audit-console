import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkBackendHealth, evaluateHealth, isBackendHealthy } from './health';

describe('evaluateHealth', () => {
  it('reports healthy when /health says healthy with healthy dependencies', () => {
    const health = evaluateHealth(
      { status: 'healthy', dependencies: { redis: 'healthy', database: { status: 'ok' }, appwrite: true } },
      { status: 'ready' },
    );
    expect(health.reachable).toBe(true);
    expect(isBackendHealthy(health)).toBe(true);
    expect(health.dependencies.redis).toBe('healthy');
  });

  it('reports a down dependency by name', () => {
    const health = evaluateHealth(
      { status: 'degraded', dependencies: { redis: 'unhealthy', database: 'healthy' } },
      undefined,
    );
    expect(isBackendHealthy(health)).toBe(false);
    expect(health.detail).toContain('redis');
  });

  it('treats a non-ready /ready payload as down', () => {
    const health = evaluateHealth({ status: 'healthy' }, { status: 'not_ready' });
    expect(isBackendHealthy(health)).toBe(false);
  });

  it('treats the legacy healthy-only /health body as healthy', () => {
    const health = evaluateHealth(
      { status: 'healthy', service: 'nexus-audit-crawler-api', version: '1.0.0', embedded_worker: true },
      undefined,
    );
    expect(isBackendHealthy(health)).toBe(true);
  });
});

describe('checkBackendHealth', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('reports unreachable when the API cannot be reached', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('fetch failed')));
    const health = await checkBackendHealth(100);
    expect(health.reachable).toBe(false);
    expect(isBackendHealthy(health)).toBe(false);
  });

  it('ignores a missing /ready endpoint (404) and trusts /health', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/ready')) return { ok: false, status: 404 };
      return { ok: true, status: 200, json: async () => ({ status: 'healthy', dependencies: { redis: 'healthy' } }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    const health = await checkBackendHealth(100);
    expect(isBackendHealthy(health)).toBe(true);
  });

  it('marks the backend down when /ready fails with a server error', async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.endsWith('/ready')) return { ok: false, status: 500 };
      return { ok: true, status: 200, json: async () => ({ status: 'healthy' }) };
    });
    vi.stubGlobal('fetch', fetchMock);
    const health = await checkBackendHealth(100);
    expect(isBackendHealthy(health)).toBe(false);
    expect(health.dependencies.ready).toBe('down');
  });
});
