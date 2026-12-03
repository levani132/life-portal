'use client';

/**
 * LP-170: no browser "broken image" icon anywhere. An `<img>` that fails to load (an expired
 * signed link, a photo deleted since, no connection) is marked `data-broken` and given an empty
 * picture of its own, which `global.css` draws as a soft tile in the theme's colours with a photo
 * outline cut out of it. One capture listener covers every image, including ones added later.
 * A later successful load (the page gave it a new link) takes the mark off again.
 *
 * `data-no-fallback` on an image (or an ancestor) leaves it alone; an image decorative enough to
 * disappear can carry `data-fallback="hide"` instead.
 */
// Transparent, 4:3 with no size of its own: an image with no width or height takes the width it
// is given and a 4:3 shape, instead of collapsing to nothing.
const EMPTY = 'data:image/svg+xml,%3Csvg xmlns=%22http://www.w3.org/2000/svg%22 viewBox=%220 0 4 3%22/%3E';

let started = false;

function mark(img: HTMLImageElement) {
  if (img.closest('[data-no-fallback]')) return;
  if (img.getAttribute('src') === EMPTY) return;
  if (img.dataset['fallback'] === 'hide') {
    img.style.visibility = 'hidden';
    return;
  }
  img.setAttribute('data-broken', '');
  // The alt text would otherwise be drawn over the tile in the browser's own font.
  if (img.alt) {
    img.setAttribute('aria-label', img.alt);
    img.setAttribute('role', 'img');
  }
  img.removeAttribute('srcset');
  img.src = EMPTY;
}

export function startImageFallback(): void {
  if (started || typeof document === 'undefined') return;
  started = true;
  document.addEventListener(
    'error',
    (event) => {
      const target = event.target;
      if (target instanceof HTMLImageElement) mark(target);
    },
    true,
  );
  document.addEventListener(
    'load',
    (event) => {
      const target = event.target;
      if (target instanceof HTMLImageElement && target.hasAttribute('data-broken') && target.getAttribute('src') !== EMPTY) {
        target.removeAttribute('data-broken');
      }
    },
    true,
  );
  // Images that failed before this listener existed (while the page was starting).
  for (const img of Array.from(document.images)) {
    if (img.complete && img.naturalWidth === 0 && img.getAttribute('src')) mark(img);
  }
}
