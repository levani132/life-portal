# Google Play listing (LP-74)

The answers for the Play Console, written from what the app does (`apps/web/src/app/privacy`).
Change them in the same change as the privacy policy. Developer account: the LifePortal
organisation account (IE Ani Beroshvili's D-U-N-S, developer name "LifePortal"), run by the owner.

## Create app

| Field | Answer |
|---|---|
| App name | `LifePortal: Calorie & Gym Log` (as on the App Store, LP-254, 2026-12-07; was `LifePortal: Life in One Place`; up to 30 characters) |
| Default language | English (United States) |
| App or game | App |
| Free or paid | **Free** (Plus is an in-app subscription; a free app can never become paid, a paid one never free) |
| Declarations | Tick both (Developer Program Policies, US export laws) |

## Set up your app (Dashboard → App content)

**Privacy policy:** `https://lifeportal.one/privacy`

**App access:** *All or some functionality is restricted.* Give the reviewers an account:
- Create it in the app like anyone else, with an address on the domain you can read (for example the alias
  `review-google@lifeportal.one`, since sign-up sends a code; its own account, not the App Store one, so a reviewer deleting one never blocks the other), a strong password, and some food, training and a post in it.
- Give the account Plus (Menu → People → the account → Plus): reviewers may not start trials or buy.
  Finish setup on it so they land on Home.
- Other information: "Sign in with the email and password above on the first screen. No 2-step
  verification is used. The account has Plus, so every feature is open, including the AI coach and
  reading meal photos. The first time a photo is read or the coach is used, the app asks once for
  consent to send that data to the named AI provider; accept it to continue."
- Never your own account. Keep it working: if its password changes, reviews fail.

**Ads:** No, the app contains no ads.

**Content rating** (the IARC questionnaire):
- Category: *Social networking, forums, blogs and user-generated content sharing* (posts, comments,
  messages, portals); if the form offers no such category, *All other app types*.
- Violence, sexuality, language, drugs, gambling: none in the app itself.
- Users can interact or exchange content: **Yes** (posts, comments, messages; reports and blocks exist).
- Shares the user's current location with others: **No** (photos are re-drawn without their location; no GPS yet).
- Digital purchases: **Yes** (Plus).
- Expect a teen-level rating because of user interaction; that is normal for a social app.

**Target audience:** the terms and privacy policy say 16 and over, so choose **16–17** and **18 and over**.
Not appealing to children. (Choosing under 13 would put the app in the Families programme: don't.)

**News app:** No. **COVID-19 apps:** No. **Government app:** No.

**Financial features:** *My app doesn't provide any financial features.* The money screens (balance,
debts, stocks, bank messages) are switched on for the owner only, not for anyone who installs the
app; revisit this answer, the data safety table and the listing if they ever open to everyone.

**Health apps:** select the fitness and nutrition kinds the form offers (activity and fitness,
nutrition and weight management, health tracking by the user). Not medical, not a medical device,
no diagnosis or treatment. The terms say it is not medical advice, and the AI coach says under its
first message that it coaches and is not a doctor.

**Data safety:**
- Collected: **Yes**. Shared: **No** (every company that handles data does so for us, as service
  providers, which Google does not count as sharing; Paddle sells Plus on the web only, not in the app).
- Encrypted in transit: **Yes**.
- Users can request deletion: **Yes**, in the app and at `https://lifeportal.one/delete-account`.

| Data type (Play's names) | Collected | Required or optional | Why (Play's purposes) |
|---|---|---|---|
| Personal info: Name, Email address, User IDs | Yes | Required | App functionality, Account management |
| Health and fitness: Health info, Fitness info | Yes | Optional (only what the person logs) | App functionality |
| Financial info: Purchase history | Yes (Plus subscription state) | Optional | App functionality |
| Messages: Other in-app messages | Yes | Optional | App functionality |
| Photos and videos: Photos, Videos | Yes | Optional | App functionality |
| App activity: Other user-generated content (posts, comments) | Yes | Optional | App functionality |
| App activity: Other actions (likes, follows, friends) | Yes | Optional | App functionality |
| App info and performance: Crash logs, Diagnostics | Yes (scrubbed: no person) | Required | App functionality, Analytics |
| Device or other IDs | Yes (the notification address, if allowed) | Optional | App functionality |
| Location, Contacts, Calendar, Audio, Files, Web history | No | | |

Not collected for advertising or marketing; nothing is sold.

## Store settings

| Field | Answer |
|---|---|
| App category | Health & Fitness |
| Tags | Health & Fitness, Nutrition, Fitness tracking, Diet & weight loss (pick from Play's list) |
| Contact email | `support@lifeportal.one` |
| Website | `https://lifeportal.one` (support page: `https://lifeportal.one/support`) |
| Phone | leave empty |

## Main store listing

**Short description** (up to 80 characters):

> Social media that makes you healthier: log food and workouts, share with friends

(80 characters exactly; the tagline, owner 2026-12-07, LP-254.)

**Full description** (up to 4,000 characters). Not the App Store's text: **Plus cannot be sold
on Android** (Google Play does not pay out to a developer in Georgia, owner, 2026-12-07), and
Play's payments policy forbids pointing to another way to buy, so the Play listing does not name
Plus at all and describes only what a Free account gets. If Plus is ever sold on Android, go back
to the App Store's text with "Google Play subscriptions" in its last lines.

> Social media that makes you healthier.
>
> Most social apps are built to keep you scrolling. LifePortal is a social network for healthy
> living: you log what you eat and how you train, share the parts you choose with friends, and
> see their meals, workouts and progress instead of junk. Everything is private until you share it.
>
> FOOD
> • Log meals fast: search, scan a barcode, or take a photo and let the AI suggest what is on the plate (a few photos a month).
> • Calories and macros against your own targets, day by day.
> • Your own foods and recipes, and meal plans you can follow.
>
> TRAINING
> • Log workouts set by set, follow a plan, and see your records and levels.
> • Rest timer, history as a list, tiles or calendar, and progress photos only you can see.
>
> YOUR PORTAL
> • A home screen made of widgets for the parts of your life you track, with your own wallpaper.
> • Choose exactly what friends may see.
>
> FRIENDS
> • Post a meal or a workout, comment, message friends, follow pages for ideas.
>
> AI COACH
> • Ask about your day or say what you ate; the coach suggests what to log, and only your tap logs it (a few messages a month).
>
> Free to use. Your data is never sold and never used to train AI models. Delete your account and
> everything in it at any time.

**Release notes** for the first production release (94, 1.0.5):

> Welcome to LifePortal: food, training and friends in one place. Log meals by search, barcode or
> photo, log workouts set by set, and share what you choose with friends.

**Graphics:**
- App icon: `apps/mobile/assets/store/play-icon-512.png` (512 × 512, full square: Play rounds it).
- Feature graphic: `apps/mobile/assets/store/play-feature-1024x500.png`.
- Phone screenshots: `apps/mobile/assets/store/play-screens/` (seven, 1080 × 1920), upload in their
  numbered order. They are made from the real app with a demo account (no real person's data):
  build the web app and API as for the screen tests, then
  `E2E_MONGODB_URI=… npx playwright test -c e2e/store/playwright.config.ts --trace off` (the raw
  phone screens, `e2e/store/store-shots.spec.ts`) and `npm i --no-save sharp && node e2e/store/compose.mjs`
  (the framed images; headlines in `PLAY_SHOTS`). Run both again when the screens change.

## Releasing

Start with **Testing → Internal testing**: up to 100 testers by email, available within minutes and
no review wait. The organisation account needs no 12-tester closed test before production.
A release needs a signed Android App Bundle (`.aab`), with Play App Signing; making it in CI is LP-145.
