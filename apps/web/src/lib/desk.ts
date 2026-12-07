/**
 * LP-265: shared desktop layout classes (`desk:` is a wide browser window, never the apps; see
 * tailwind.config.js). A full-screen phone page (the post composer, the food camera) becomes a
 * centered panel at desktop width; `!` because those pages place themselves with inline styles
 * that follow the phone's keyboard.
 */
export const DESK_PANEL =
  'desk:!inset-auto desk:!left-1/2 desk:!top-[4vh] desk:!h-[92vh] desk:!w-[min(640px,92vw)] desk:!-translate-x-1/2 desk:!transform desk:!translate-y-0 desk:rounded-3xl desk:border desk:border-border desk:shadow-2xl';
