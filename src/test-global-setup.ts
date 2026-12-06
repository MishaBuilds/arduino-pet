// Runs in the Vitest main process (not in a worker). Vitest 5 formats failed
// assertions with Map.groupBy, which Node 20 does not ship yet.
type GroupBy = <K, T>(
  items: Iterable<T>,
  callback: (item: T, index: number) => K,
) => Map<K, T[]>;

const mapWithGroupBy = Map as unknown as { groupBy?: GroupBy };

if (typeof mapWithGroupBy.groupBy !== 'function') {
  mapWithGroupBy.groupBy = function groupBy<K, T>(
    items: Iterable<T>,
    callback: (item: T, index: number) => K,
  ): Map<K, T[]> {
    const groups = new Map<K, T[]>();
    let index = 0;
    for (const item of items) {
      const key = callback(item, index);
      const group = groups.get(key);
      if (group) group.push(item);
      else groups.set(key, [item]);
      index += 1;
    }
    return groups;
  };
}

export function setup() {
  // The polyfill is installed at module load; nothing else to do.
}

export function teardown() {}
