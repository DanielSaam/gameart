let counter = 0;

/** Short unique id, good enough for local documents. */
export function uid(prefix = ''): string {
  counter = (counter + 1) % 1_000_000;
  return prefix + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) + counter.toString(36);
}
