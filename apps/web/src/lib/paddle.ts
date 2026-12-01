'use client';

/**
 * Paddle.js v2, loaded only when someone taps "Get Plus" (owner, 2026-12-01: Paddle is the
 * merchant of record). The transaction is made by our server with the account id in it; the
 * browser only opens it in Paddle's overlay. Plus turns on from Paddle's webhook, never from here.
 */
interface PaddleJs {
  Environment: { set: (environment: 'sandbox' | 'production') => void };
  Initialize: (options: { token: string; pwCustomer?: { id: string }; eventCallback?: (event: { name?: string }) => void }) => void;
  Checkout: {
    open: (options: { transactionId: string; settings?: { displayMode?: 'overlay'; successUrl?: string; theme?: 'light' | 'dark'; allowLogout?: boolean } }) => void;
  };
}

declare global {
  interface Window {
    Paddle?: PaddleJs;
  }
}

const SCRIPT = 'https://cdn.paddle.com/paddle/v2/paddle.js';
let ready: Promise<PaddleJs> | null = null;
/** Paddle.js is initialised once per page, so its events go to whoever opened a checkout last. */
let listener: ((name: string) => void) | undefined;

/** Loads and initialises Paddle.js once per page. */
export function loadPaddle(clientToken: string, sandbox: boolean, onEvent?: (name: string) => void, customerId?: string): Promise<PaddleJs> {
  listener = onEvent;
  ready ??= new Promise<PaddleJs>((resolve, reject) => {
    const start = () => {
      const paddle = window.Paddle;
      if (!paddle) return reject(new Error('Paddle could not be loaded.'));
      if (sandbox) paddle.Environment.set('sandbox');
      // `pwCustomer` is for Paddle Retain: the person's Paddle customer id, when they have one.
      paddle.Initialize({ token: clientToken, ...(customerId ? { pwCustomer: { id: customerId } } : {}), eventCallback: (event) => event.name && listener?.(event.name) });
      resolve(paddle);
    };
    if (window.Paddle) return start();
    const script = document.createElement('script');
    script.src = SCRIPT;
    script.async = true;
    script.onload = start;
    script.onerror = () => {
      ready = null;
      reject(new Error('Paddle could not be loaded. Check your connection and try again.'));
    };
    document.head.appendChild(script);
  });
  return ready;
}

/** Opens Paddle's checkout over the page for a transaction our server made. */
export async function openPaddleCheckout(input: { clientToken: string; sandbox: boolean; transactionId: string; customerId?: string; successUrl?: string; onEvent?: (name: string) => void }) {
  const paddle = await loadPaddle(input.clientToken, input.sandbox, input.onEvent, input.customerId);
  const dark = window.matchMedia('(prefers-color-scheme: dark)').matches;
  paddle.Checkout.open({ transactionId: input.transactionId, settings: { displayMode: 'overlay', ...(input.successUrl ? { successUrl: input.successUrl } : {}), theme: dark ? 'dark' : 'light', allowLogout: false } });
}
