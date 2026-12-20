/**
 * Polling with a failure budget (P1-7). A poller wraps one load attempt:
 * transient failures are counted, and after `maxConsecutiveFailures` the
 * poller gives up instead of rejecting forever in the background. The caller
 * owns the interval; it stops the interval when `givenUp` becomes true and
 * offers a Retry that calls `reset()` and loads again.
 */
export type PollRunner = {
  /** Run one poll attempt. Returns true when the attempt succeeded. */
  tick: () => Promise<boolean>;
  /** Consecutive failures so far. */
  readonly failures: number;
  /** True once the failure budget is exhausted. */
  readonly givenUp: boolean;
  /** Clear the failure count (used by Retry). */
  reset: () => void;
};

export function createPollRunner(
  load: () => Promise<unknown>,
  options: { maxConsecutiveFailures?: number; onGiveUp?: (failures: number) => void } = {},
): PollRunner {
  const maxConsecutiveFailures = options.maxConsecutiveFailures ?? 3;
  let failures = 0;
  let givenUp = false;
  return {
    async tick() {
      if (givenUp) return false;
      try {
        await load();
        failures = 0;
        return true;
      } catch {
        failures += 1;
        if (failures >= maxConsecutiveFailures) {
          givenUp = true;
          options.onGiveUp?.(failures);
        }
        return false;
      }
    },
    get failures() {
      return failures;
    },
    get givenUp() {
      return givenUp;
    },
    reset() {
      failures = 0;
      givenUp = false;
    },
  };
}
