import { AsyncLocalStorage } from 'node:async_hooks';
import type { NextFunction, Request, Response } from 'express';

/**
 * LP-325: one read, once per request. A screen's call builds several widgets and cards at once,
 * and each asked again for the same account's access, food profile or training streak (a
 * `GET /social/me` ran the access check six times and the food profile four). `perRequest()`
 * shares the first answer with the rest of the same request.
 *
 * Only a GET (or HEAD) shares anything: a write may change what it read and read it again, and
 * must see the change. Outside a request (schedules, tests) every call runs. A failed read is not
 * kept, so the next caller tries again. Callers get the same object: keep what is shared plain and
 * hand out a copy where a caller could change it.
 */
const store = new AsyncLocalStorage<Map<string, Promise<unknown>>>();

export function requestMemo() {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (req.method !== 'GET' && req.method !== 'HEAD') return next();
    store.run(new Map(), next);
  };
}

/** Runs `read` once per GET request for `key`; every other caller in that request gets its answer. */
export function perRequest<T>(key: string, read: () => Promise<T>): Promise<T> {
  const memo = store.getStore();
  if (!memo) return read();
  const kept = memo.get(key) as Promise<T> | undefined;
  if (kept) return kept;
  const pending = read();
  memo.set(key, pending);
  pending.catch(() => memo.delete(key));
  return pending;
}

/** For tests: runs `body` as if inside one GET request. */
export function withRequestMemo<T>(body: () => T): T {
  return store.run(new Map(), body);
}

/**
 * A copy of a shared answer that a caller may change: plain objects, arrays, Maps, Sets and Dates
 * are copied; anything else (an ObjectId, a Buffer) is kept as it is, since `structuredClone`
 * would turn an ObjectId into a plain object and change how it is sent.
 */
export function copyOf<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(copyOf) as T;
  if (value instanceof Date) return new Date(value.getTime()) as T;
  if (value instanceof Map) return new Map([...value].map(([k, v]) => [k, copyOf(v)])) as T;
  if (value instanceof Set) return new Set([...value].map(copyOf)) as T;
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) return value;
  return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copyOf(v)])) as T;
}
