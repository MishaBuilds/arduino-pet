// Vitest 5 uses Map.groupBy internally. Node 20 does not ship it yet, so a
// failing assertion can crash the runner before it prints the real failure.
// The polyfill is intentionally tiny and only installed when missing.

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
