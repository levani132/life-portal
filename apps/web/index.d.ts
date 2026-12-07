/// <reference types="react/canary" />
// LP-263: React's <ViewTransition>, which Next.js's bundled React has (screen slides).
/* eslint-disable @typescript-eslint/no-explicit-any */
declare module '*.svg' {
  const content: any;
  export const ReactComponent: any;
  export default content;
}
