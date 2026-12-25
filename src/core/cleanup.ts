/**
 * Runs every step, also after one that throws, and then throws what went wrong together: a part that cannot
 * clean up after itself must not keep the rest from going.
 */
export function runAll(steps: Iterable<() => void>): void {
  const errors: unknown[] = [];
  for (const step of steps) {
    try {
      step();
    } catch (e) {
      if (e instanceof AggregateError) errors.push(...(e.errors as unknown[]));
      else errors.push(e);
    }
  }
  if (!errors.length) return;
  const texts = errors.map((e) => (e instanceof Error ? e.message : String(e)));
  throw new AggregateError(errors, `Cleaned up, with ${errors.length} error(s): ${texts.join("; ")}`);
}
