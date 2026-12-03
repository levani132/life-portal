/** LP-137: which reads on screen came from the phone (`reads.ts`), for the offline bar. */
/** Paths answered from the device on the last read, and when that copy was fetched. */
const fromDevice = new Map<string, number>();
const deviceListeners = new Set<() => void>();
export const isDeviceCopy = (path: string) => fromDevice.has(path);

export function setFromDevice(path: string, savedAt: number | undefined) {
  const had = fromDevice.get(path);
  if (savedAt === undefined) fromDevice.delete(path);
  else fromDevice.set(path, savedAt);
  if (had !== savedAt) for (const listener of deviceListeners) listener();
}

/** LP-137: the oldest copy on screen answered from the device, for "Offline · last updated". */
export function oldestDeviceCopy(): number | undefined {
  let oldest: number | undefined;
  for (const at of fromDevice.values()) oldest = oldest === undefined ? at : Math.min(oldest, at);
  return oldest;
}

export function onDeviceCopies(listener: () => void): () => void {
  deviceListeners.add(listener);
  return () => deviceListeners.delete(listener);
}

/** For Settings and sign-out: nothing is shown from the device any more. */
export function forgetDeviceCopies() {
  fromDevice.clear();
  for (const listener of deviceListeners) listener();
}

