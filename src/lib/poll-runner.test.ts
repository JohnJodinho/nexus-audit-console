import { describe, expect, it, vi } from 'vitest';
import { createPollRunner } from './poll-runner';

describe('createPollRunner', () => {
  it('resets the failure count after a success', async () => {
    const load = vi.fn().mockRejectedValueOnce(new Error('500')).mockResolvedValue(undefined);
    const runner = createPollRunner(load);
    expect(await runner.tick()).toBe(false);
    expect(runner.failures).toBe(1);
    expect(await runner.tick()).toBe(true);
    expect(runner.failures).toBe(0);
    expect(runner.givenUp).toBe(false);
  });

  it('gives up after the max consecutive failures and stops calling load', async () => {
    const load = vi.fn().mockRejectedValue(new Error('500'));
    const onGiveUp = vi.fn();
    const runner = createPollRunner(load, { maxConsecutiveFailures: 3, onGiveUp });
    expect(await runner.tick()).toBe(false);
    expect(await runner.tick()).toBe(false);
    expect(await runner.tick()).toBe(false);
    expect(runner.givenUp).toBe(true);
    expect(onGiveUp).toHaveBeenCalledTimes(1);
    expect(load).toHaveBeenCalledTimes(3);
    expect(await runner.tick()).toBe(false);
    expect(load).toHaveBeenCalledTimes(3);
  });

  it('reset restores polling after giving up', async () => {
    const load = vi.fn().mockRejectedValue(new Error('500'));
    const runner = createPollRunner(load, { maxConsecutiveFailures: 2 });
    await runner.tick();
    await runner.tick();
    expect(runner.givenUp).toBe(true);
    runner.reset();
    expect(runner.givenUp).toBe(false);
    load.mockResolvedValueOnce(undefined);
    expect(await runner.tick()).toBe(true);
    expect(runner.failures).toBe(0);
  });
});
