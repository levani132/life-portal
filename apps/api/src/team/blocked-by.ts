/**
 * LP-219: would "task waits for blocker" close a loop?
 *
 * Follows what the blocker waits for, then what that waits for, and so on. If the chain comes
 * back to the task, the two (or more) would wait for each other forever: finishing either is
 * the only thing that frees the other. A chain that already loops without the task stops too,
 * so a bad row in the database never spins this forever.
 *
 * `waitsFor` answers one task's `blockedById` (or nothing).
 */
export async function closesLoop(
  taskId: string,
  blockerId: string,
  waitsFor: (id: string) => Promise<string | undefined>,
): Promise<boolean> {
  const seen = new Set<string>();
  let current: string | undefined = blockerId;
  while (current && !seen.has(current)) {
    if (current === taskId) return true;
    seen.add(current);
    current = await waitsFor(current);
  }
  return false;
}
