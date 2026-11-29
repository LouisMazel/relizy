/**
 * Run a task per item, a limited number of them at the same time, the results in
 * the order of the items. Rejects with the first error.
 *
 * @param items - The items.
 * @param concurrency - How many tasks run at the same time.
 * @param fn - The task of an item.
 * @returns The results, in the order of the items.
 * @example
 * ```ts
 * const pages = await mapWithConcurrency(urls, 8, url => fetch(url).then(response => response.text()))
 * ```
 */
export async function mapWithConcurrency<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = Array.from({ length: items.length })
  let next = 0
  async function worker() {
    while (next < items.length) {
      const index = next++
      results[index] = await fn(items[index]!)
    }
  }
  await Promise.all(Array.from({
    length: Math.min(concurrency, items.length),
  }, worker))
  return results
}
