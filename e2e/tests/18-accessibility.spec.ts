import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { account, expect, signIn, test } from '../support';

/**
 * LP-207: automated accessibility checks (axe, WCAG 2.1 A and AA) on the main screens, in light
 * and dark, so a regression fails CI. Two rules are off, each for a recorded reason:
 * - `meta-viewport`: zoom is locked off on purpose (CLAUDE.md, "Zoom is locked off"); the owner's
 *   decision, not an oversight. Text size follows the phone's setting instead (LP-152).
 * - `color-contrast`: the colours are the active theme's, which is data (spec 037, "do not change
 *   v0"); the theme editor's readability check guards them (`themeProblems`).
 * VoiceOver, TalkBack and Voice Control still need a person on a phone.
 */
const RULES_OFF = ['meta-viewport', 'color-contrast'];

async function check(page: Page, where: string) {
  // Reduce Motion ends every animation, so nothing is caught half-faded.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.waitForLoadState('networkidle').catch(() => undefined);
  await page.waitForTimeout(800);
  const problems: string[] = [];
  for (const colorScheme of ['light', 'dark'] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: 'reduce' });
    const result = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).disableRules(RULES_OFF).analyze();
    for (const violation of result.violations) {
      problems.push(`${where} (${colorScheme}) ${violation.id}: ${violation.help} → ${violation.nodes.map((node) => node.target.join(' ')).slice(0, 4).join(', ')}`);
    }
  }
  return problems;
}

test('the public pages pass the automated accessibility checks', async ({ page }) => {
  const problems: string[] = [];
  for (const path of ['/login', '/register', '/pricing', '/for-trainers', '/privacy']) {
    await page.goto(path);
    problems.push(...(await check(page, path)));
  }
  expect(problems).toEqual([]);
});

test('the main screens pass the automated accessibility checks', async ({ page }) => {
  test.setTimeout(180_000);
  const ana = await account('Ana');
  await signIn(page, ana);
  const problems: string[] = [];
  for (const path of ['/', '/nutrition', '/training', '/messages', '/search', '/profile', '/menu', '/settings', '/settings/ai-usage', '/friends']) {
    await page.goto(path);
    problems.push(...(await check(page, path)));
  }
  expect(problems).toEqual([]);
});
