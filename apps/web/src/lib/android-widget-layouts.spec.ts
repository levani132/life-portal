/** @jest-environment node */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/**
 * LP-204: a home-screen widget's layout may use only the views Android lets a widget inflate
 * (RemoteViews); anything else and the launcher shows "Can't load widget". A plain <View> spacer
 * did exactly that to the Training widget.
 */
const ALLOWED = new Set([
  'FrameLayout', 'LinearLayout', 'RelativeLayout', 'GridLayout',
  'AnalogClock', 'Button', 'Chronometer', 'ImageButton', 'ImageView', 'ProgressBar', 'TextView',
  'ViewFlipper', 'ListView', 'GridView', 'StackView', 'AdapterViewFlipper', 'ViewStub',
]);
const layouts = join(__dirname, '../../../mobile/android/app/src/main/res/layout');

describe('Android widget layouts', () => {
  const files = readdirSync(layouts).filter((name) => name.startsWith('lp_widget'));

  it('are found', () => expect(files.length).toBeGreaterThanOrEqual(3));

  it.each(files)('%s uses only views a widget may show', (name) => {
    const tags = [...readFileSync(join(layouts, name), 'utf8').matchAll(/<([A-Za-z][\w.]*)[\s/>]/g)].map((match) => match[1]);
    expect(tags.filter((tag) => !ALLOWED.has(tag))).toEqual([]);
  });
});
