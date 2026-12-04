import { canScrollToward, sidewaysOwner } from './tab-host';

function scroller(scrollLeft: number, scrollWidth = 300, clientWidth = 100) {
  const el = document.createElement('div');
  el.style.overflowX = 'auto';
  Object.defineProperty(el, 'scrollWidth', { value: scrollWidth });
  Object.defineProperty(el, 'clientWidth', { value: clientWidth });
  el.scrollLeft = scrollLeft;
  Object.defineProperty(el, 'scrollLeft', { value: scrollLeft });
  return el;
}

describe('tab swipes over sideways scrollers', () => {
  it('leaves a swipe to a scroller only while it can still scroll that way', () => {
    // A finger moving left (dx < 0) shows what is to the right.
    expect(canScrollToward(scroller(0), -10)).toBe(true);
    expect(canScrollToward(scroller(200), -10)).toBe(false);
    expect(canScrollToward(scroller(0), 10)).toBe(false);
    expect(canScrollToward(scroller(100), 10)).toBe(true);
  });

  it('lists the scrollers a touch starts in, and gives way entirely to fields and marked areas', () => {
    const root = document.createElement('div');
    const track = scroller(0);
    const photo = document.createElement('img');
    track.appendChild(photo);
    root.appendChild(track);
    expect(sidewaysOwner(photo, root)).toEqual([track]);
    track.setAttribute('data-no-tab-swipe', '');
    expect(sidewaysOwner(photo, root)).toBe(true);
  });
});
