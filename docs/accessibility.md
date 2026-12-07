# Accessibility

LP-207. The goal is to declare Apple's Accessibility Nutrition Label (and Google Play's) truthfully.
Today only Dark Interface is declared (`docs/store/app-store.md`).

## Checked automatically (CI)

`e2e/tests/18-accessibility.spec.ts` runs axe (WCAG 2.1 A and AA) on the public pages (sign-in,
sign-up, pricing, privacy) and the main screens (Home, Food, Training, Messages, Search, profile,
Menu, Settings, AI this month, Friends), in light and dark, with Reduce Motion on so nothing is
caught half-faded. It runs last in the screen tests, so it also sees the posts other tests made.
Any violation fails CI. Two rules are off, each for a reason:

- `meta-viewport`: zoom is locked off on purpose (CLAUDE.md, "Zoom is locked off"); the owner's
  decision. Text follows the phone's text size instead (LP-152).
- `color-contrast`: colours belong to the active theme, which is data (spec 037); the theme
  editor's readability check (`themeProblems`) guards them. See "Open" below.

## Built in

- **Reduce Motion**: a floor in `global.css` ends every CSS animation and transition at once;
  screens with a still look of their own keep theirs. Movement that follows the finger stays.
- **Links in a sentence are underlined** (`p a`, and every link in the legal pages), so they are
  told apart by more than colour.
- **Spoken names start with the visible text** (WCAG 2.5.3): the wordmark is "LifePortal, Home";
  controls whose visible text says it all carry no `aria-label` (meal sections, widget titles, a
  training post's card).

## Open

- **Contrast of the theme** (owner's decision). In v0, light mode, the information, highlight,
  protein and carbs text colours are below 4.5:1, and white text on the bright fills (success,
  warning, danger, information, highlight, fresh; chat bubbles, badges, pills) is 2.0–4.2:1.
  v0 is not changed (themes.md); the fix is a preset or the active theme, and tightening
  `READABILITY_PAIRS` so the editor refuses it.
- **Larger Text**: the cap is **160%** (was 130%; `MAX_SCALE` in `lib/text-scale.ts`). Checked at
  160% and 200% at phone width: Home, Food (and the log sheet), Training (and a workout), Messages,
  the coach chat, Search, profile, Menu, Settings, AI this month, Friends. Above 130% `<html>` gets
  `data-large-text`, and a glass tab strip keeps each word whole and scrolls sideways; titles that
  used to cut off wrap (dialog titles, the workout's title and bar, the coach header, Training's
  weekly card, Food's date). At 200% the meal chips in the log sheet still cut "Breakfast", and
  the screens not listed have not been checked, so the cap stays at 160% for now.
- **VoiceOver, TalkBack and Voice Control** through the common tasks, on phones: reading order,
  focus after a dialog, live announcements (rest timer, saved/failed), the sortable grid, macro
  rings and swipe gestures (an alternative for each).
- **Not by colour alone**: macro rings, challenge ticks, statuses and charts carry a shape, icon
  or word as well.
