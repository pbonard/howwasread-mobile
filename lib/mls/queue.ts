let queue: Promise<unknown> = Promise.resolve();

export function withMls<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}
