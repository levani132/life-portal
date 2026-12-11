/**
 * LP-330: unit tests run against an absolute API address, whatever the machine's `.env.local`
 * says. `next/jest` loads that file, and a developer's `NEXT_PUBLIC_API_URL=/api` switched
 * `api.ts` into cookie mode and failed the token and Google sign-in tests on that machine only.
 * A spec that needs cookie mode sets the variable itself before importing (`api-cookie.spec.ts`).
 */
process.env['NEXT_PUBLIC_API_URL'] = 'http://localhost:3333/api';
