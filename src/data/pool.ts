/**
 * Run promise-returning tasks with at most `limit` in flight.
 * Results are returned in the same order as `tasks`. If any task rejects,
 * the returned promise rejects and no further tasks are started.
 */
export async function runPool<T>(
  tasks: ReadonlyArray<() => Promise<T>>,
  limit: number,
): Promise<T[]> {
  const results: T[] = new Array<T>(tasks.length);
  const workerCount = Math.min(
    tasks.length,
    Number.isFinite(limit) ? Math.max(1, Math.floor(limit)) : tasks.length,
  );
  let next = 0;
  let failed = false;

  async function worker(): Promise<void> {
    while (!failed && next < tasks.length) {
      const index = next++;
      try {
        results[index] = await tasks[index]();
      } catch (err) {
        failed = true;
        throw err;
      }
    }
  }

  await Promise.all(Array.from({ length: workerCount }, () => worker()));
  return results;
}
