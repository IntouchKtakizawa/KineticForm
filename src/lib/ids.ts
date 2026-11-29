let counter = 0;

/**
 * Collision-resistant local ID. `Date.now()` alone produced duplicate set IDs
 * when "Add set" was tapped twice within the same millisecond, which made one
 * edit change two rows.
 */
export function createId(prefix: string) {
  counter = (counter + 1) % 1_000_000;
  return `${prefix}-${Date.now().toString(36)}-${counter.toString(36)}-${Math.random()
    .toString(36)
    .slice(2, 7)}`;
}
