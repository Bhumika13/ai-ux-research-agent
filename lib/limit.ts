// Runs fn over items with at most `limit` in flight, preserving order.
export async function mapLimit<T, R>(
  items: T[],
  limit: number,
  fn: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index], index);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// A queue that jobs can join at any time; at most `limit` run at once.
export function createLimiter(limit: number) {
  let active = 0;
  const waiting: (() => void)[] = [];
  const startNext = () => {
    if (active >= limit) return;
    const start = waiting.shift();
    if (!start) return;
    active++;
    start();
  };
  return function run<T>(job: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      waiting.push(() => {
        job().then(resolve, reject).finally(() => {
          active--;
          startNext();
        });
      });
      startNext();
    });
  };
}
