/**
 * Spec 051: the centre button opens one camera with two modes. Food (the default) reads any
 * barcode it sees and sends a captured photo to the meal reader; Post is the new post page. The
 * last mode used is remembered on this device, so someone who mostly posts lands on Post.
 */
export type CaptureMode = 'food' | 'post';

const KEY = 'lp.capture.mode';

export function lastCaptureMode(): CaptureMode {
  try {
    return window.localStorage.getItem(KEY) === 'post' ? 'post' : 'food';
  } catch {
    return 'food';
  }
}

export function rememberCaptureMode(mode: CaptureMode): void {
  try {
    window.localStorage.setItem(KEY, mode);
  } catch {
    /* remembered for this visit only */
  }
}

/** The routes the centre button opens. Neither is a tab: both own the whole screen. */
export const CAPTURE_ROUTES = ['/log', '/new'] as const;
export const isCaptureRoute = (pathname: string) => (CAPTURE_ROUTES as readonly string[]).includes(pathname);
