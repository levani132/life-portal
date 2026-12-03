'use client';

import { CapacitorHttp } from '@capacitor/core';
import { isNativeApp } from './native';

/**
 * LP-167: a stored photo (an R2 signed link) as bytes the page may draw or re-upload. In a browser
 * that is a CORS fetch, fresh (no-store), so a copy shown earlier through an <img> never taints a
 * canvas. In the app the page's origin is `capacitor://localhost` / `https://localhost`, which the
 * bucket's CORS rule may not list, so the app's own HTTP client fetches it instead: it is not
 * subject to CORS, and the link it uses is the same signed, expiring one. Null when it cannot.
 */
export async function fetchStoredFile(url: string): Promise<Blob | null> {
  try {
    if (isNativeApp()) {
      const response = await CapacitorHttp.get({ url, responseType: 'blob' });
      if (response.status < 200 || response.status >= 300 || typeof response.data !== 'string') return null;
      const type = headerOf(response.headers, 'content-type') ?? 'image/jpeg';
      return base64Blob(response.data, type);
    }
    const response = await fetch(url, { mode: 'cors', cache: 'no-store' });
    return response.ok ? await response.blob() : null;
  } catch {
    return null;
  }
}

function headerOf(headers: Record<string, string> | undefined, name: string): string | undefined {
  if (!headers) return undefined;
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
  return key ? headers[key] : undefined;
}

function base64Blob(data: string, type: string): Blob {
  const binary = atob(data.replace(/^data:[^,]*,/, ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: type.split(';')[0] });
}
