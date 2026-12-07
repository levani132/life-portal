# App Store listing (LP-74)

The answers for App Store Connect, written from what the app does (`apps/web/src/app/privacy`).
Change them in the same change as the privacy policy. Team SV43ML6496 (individual enrolment, the
owner); app record "LifePortal: Life in One Place", bundle id `one.lifeportal.app`, SKU
`lifeportal`. The Google Play side is `google-play.md`; the description is kept the same on both.

## App Information

| Field | Answer |
|---|---|
| Name (30) | `LifePortal: Life in One Place` ("LifePortal" alone is taken in the store; the home screen still says LifePortal) |
| Subtitle (30) | `Food, training and friends` |
| Primary category | Health & Fitness |
| Secondary category | Social Networking |
| Content rights | Does not contain third-party content it lacks rights to. (Foods from Open Food Facts are ODbL and attributed; posts are the members' own.) |
| Age rating | Questionnaire below; expect **16+** |
| Privacy policy URL | `https://lifeportal.one/privacy` |
| User privacy choices URL | `https://lifeportal.one/delete-account` |

## Pricing and Availability

**Free.** All countries except China mainland (see App Compliance). Version 1.0 sells nothing:
Plus comes as in-app subscriptions through RevenueCat (LP-71; built, sold from the first version
whose build carries the plugin once its products and keys are set: `docs/modules/billing.md`,
"Setting it up"). The app must never sell Plus any other way nor point to buying it elsewhere
(guideline 3.1.1): Paddle's checkout is hidden in the apps (`lib/plus-checkout.ts`) and so is the
Pricing link of the legal pages (`data-web-only`). Do not mention web prices or "buy on the web" in
the listing either. With in-app purchases, the version that first sells them lists them under
"In-App Purchases and Subscriptions", and the review notes say the review account already has
Plus (a sandbox purchase works with any sandbox Apple ID).

## Version information (1.0)

**Promotional text** (170, can change any time without a review):

> New: challenges with friends. Race, survive or reach a team goal on protein, logging, workouts or a calorie deficit, scored on each person's own targets.

**Description** (4,000):

> LifePortal is one private place for the things you track: what you eat, how you train and your
> body weight. Everything is private until you choose to share it.
>
> FOOD
> • Log meals fast: search, scan a barcode, or take a photo and let the AI suggest what is on the plate (a few photos a month are free, more with Plus).
> • Calories and macros against your own targets, day by day.
> • Your own foods and recipes, and meal plans you can follow.
>
> TRAINING
> • Log workouts set by set, follow a plan, and see your records and levels.
> • Rest timer on the lock screen, history as a list, tiles or calendar, and progress photos only you can see.
> • Works with Apple Health: steps and active energy adjust your food targets; workouts and weigh-ins can be saved there.
>
> YOUR PORTAL
> • A home screen made of widgets for the parts of your life you track, with your own wallpaper.
> • Home screen and lock screen widgets for today's food and your next workout.
> • Choose exactly what friends may see.
>
> FRIENDS
> • Post a meal or a workout, comment, message friends, follow pages for ideas.
> • Group chats and challenges: a race, survival or a team goal, each person scored on their own targets. Friends see a tick per day, never what you ate.
>
> AI COACH
> • Ask about your day or say what you ate; the coach suggests what to log, and only your tap logs it.
> • A few messages a month with the assistant coach are free. The head coach, shown in the screenshots, is part of LifePortal Plus.
>
> LIFEPORTAL PLUS
> Tracking food, training and weight, posts, friends and messages are free. Plus is optional and adds more of the AI:
> • A meal photo read for every meal, and nutrition labels read from a photo.
> • The head coach as well as the assistant coach, with coach credits every month, and a coach that remembers what matters to you.
> • More progress photo angles a day, lined up with your last photo and compared side by side.
>
> Your data is never sold and never used to train AI models. Delete your account and everything
> in it at any time, in the app.

From the version that sells Plus in the app, add these lines at the end (Apple asks a description
of an auto-renewing subscription to say so and to link the terms; the price itself is shown by the
store, so never write one here):

> LifePortal Plus is a monthly or yearly subscription. It renews automatically until you cancel it
> in your App Store subscriptions, at least a day before it renews.
> Terms: https://lifeportal.one/terms · Privacy: https://lifeportal.one/privacy

What the description says is free and what is Plus must match `/pricing` (its `ROWS`) and the AI
settings; change them together.

**Keywords** (100 characters, commas, no spaces needed; the name and subtitle already count):

> calorie,counter,macro,protein,diet,meal,nutrition,workout,gym,log,tracker,weight,fitness,habit

**Support URL:** `https://lifeportal.one/support` (public: the common questions and the support
address; `apps/web/src/app/support`).
**Marketing URL:** `https://lifeportal.one`.
**Copyright:** `2026 Ani Beroshvili` (the legal owner of the individual enterprise).

**Header** (Product Page Information → Header and Search Results; one image, cropped for search):
`apps/mobile/assets/store/appstore-header-3840x1646.png` ("Life in one place", three screens side by side, none covering another), made
by `node e2e/store/header.mjs` from the screenshots' own raw screens (food, home, workout: all
free, so no Plus note is needed); everything that matters is kept to the middle so both crops show it.

**Search results asset** (the same box, Search Results tab; 3840 × 2560, 3:2, shown small):
`apps/mobile/assets/store/appstore-search-3840x2560.png`: the title large and two bigger phones,
made by the same script.

**Screenshots:** "iPhone with Dynamic Island (medium display)", the 6.3-inch size App Store
Connect asks for: `apps/mobile/assets/store/appstore-screens/` (seven, 1206 × 2622; it refused
1320 × 2868 there), uploaded in their numbered order; Apple scales them for other iPhones. No iPad
screenshots: the app is **iPhone only** (`TARGETED_DEVICE_FAMILY = 1` on every target, 2026-12-06),
because its screens are made for phones and Apple lets iPad be added later but never removed once
released.

| # | File | Headline | Line under it |
|---|---|---|---|
| 1 | `1-food.png` | Log a meal in seconds | Search, scan a barcode or snap a photo |
| 2 | `2-home.png` | Your day, in one place | Food, training and friends together |
| 3 | `3-coach.png` | Ask your AI coach | The head coach, part of LifePortal Plus |
| 4 | `4-workout.png` | Train with a plan | Sets, rest timer and records as you go |
| 5 | `5-training.png` | Watch yourself get stronger | Records, levels and every workout |
| 6 | `6-portal.png` | Your portal, your rules | Choose exactly what friends can see |
| 7 | `7-post.png` | Share your wins | Post meals and workouts with friends |

Two rules for these (guidelines 2.3.2 and 2.3.3): every screen is the iPhone app itself, and a
screen that needs Plus says so on the image. Six are taken on a Free account (the header reads
plain "LifePortal"); only the coach screen is taken with Plus, and its line names Plus.

**Making them again.** The screens are the iPhone app on an iPhone 16 Pro Max simulator (light
mode, status bar 9:41, full battery and signal: `xcrun simctl status_bar <device> override --time
09:41 --batteryState charged --batteryLevel 100 --cellularBars 4 --wifiBars 3`), signed in to a
made-up account on a **local** stack, never production:

1. Start a local MongoDB and the built API on their own ports (the environment of
   `e2e/playwright.config.ts`, plus any placeholder `ANTHROPIC_API_KEY` so the coach shows as
   available).
2. `LP_API=http://localhost:<port>/api LP_MONGO=mongodb://127.0.0.1:<port> LP_CREDS=<file>
   node e2e/store/seed-local.mjs` fills it: three people, a food day, two weeks of workouts, one
   workout in progress, posts, a chat. It refuses any address that is not this computer, and writes
   the account's sign-in to `<file>`.
3. `LP_NATIVE_API_URL=http://localhost:<port>/api npm run mobile:sync`, build the app for the
   simulator and sign in. An unsigned simulator build forgets its session when it is closed, so
   sign in once and leave it open.
4. Take the workout screen first, run the seeder again with `finish` (ends the workout), then
   food, home, training history, the portal and the post; run it with `plus` (Plus, the coach's
   chat) and take the coach; `free` takes Plus away again. Save them to `e2e/store/raw-ios/` as
   `food`, `home`, `coach`, `workout`, `training`, `portal`, `post` (`.png`, 1320 × 2868).
5. `npm i --no-save sharp && node e2e/store/compose.mjs && node e2e/store/header.mjs` frames them
   and makes the header and search image. Run `npm run mobile:sync` again without the variable so
   the app points at production.

The Play screenshots are a separate set made from the web app (`google-play.md`, "Graphics");
`compose.mjs` writes each set whose raw screens are there.

## App Compliance

- **China mainland** (Security Assessment, AI Generated or Synthetic Content): not distributed
  there. Pricing and Availability → untick China mainland: a social app with AI features needs
  Chinese filings (ICP, security assessment, AI service registration) and our AI providers are not
  offered there. Hong Kong, Macao and Taiwan stay.
- **Digital Services Act:** declared a **trader** (Plus is sold), so Apple verifies and shows in
  EU storefronts an address, a phone number and `support@lifeportal.one`. Without it the app is
  removed from the EU. Submitted 2026-12-06 as Levan Beroshvili (the personal account; see
  DECISIONS 2026-12-06), in review.
- **Paid Apps Agreement:** not signed until Plus is sold in the app (LP-71); it needs the legal
  entity, bank and tax details, and the steps in DECISIONS 2026-12-06 first.
- **Regulated medical device:** declared **No** (Health & Fitness asks): food and training
  tracking with general guidance; no diagnosis, treatment or monitoring of a condition, and the
  terms say it is not medical advice.

## Accessibility (Accessibility Nutrition Labels)

Voluntary; a feature is declared only when the common tasks (sign up, log food, log a workout,
post, message) work with it. Declared now: **Dark Interface** (every screen has light and dark).
Not yet: VoiceOver, Voice Control, Larger Text (capped at 130%, LP-152; Apple expects up to
200%), Sufficient Contrast, Differentiate Without Color Alone, Reduced Motion (partly done, not
audited), Captions and Audio Descriptions (members' videos have none). The pass that lets most of
these be declared is LP-207.

## App Review Information

- **Sign-in required: yes.** A review account, never the owner's: create it in the app with an
  address you can read (alias `review-apple@lifeportal.one`; sign-up sends a code), a strong password,
  some food, a workout and a post in it, setup finished, and Plus given to it (Menu → People →
  the account → Plus) so every feature is open. **One account per store** (`review-apple@` here,
  `review-google@` on Play): Apple checks that an account can be deleted and a reviewer may
  really do it, which must never lock the other store's review out. If one is deleted, make a new
  one with the same steps and update its store's sign-in details.
- **Notes:**
  > Sign in with the email and password above (Sign in with Apple also works with any Apple ID).
  > The account has Plus, so every feature is open, including the AI coach and reading meal photos.
  > The first time a photo is read or the coach is used, the app asks once for consent to send
  > that data to the named AI provider; accept it to continue. Apple Health is optional (You →
  > Settings → Apple Health). Delete account: Menu → Your data and account → Delete account.
  > Plus is not sold in this version (in-app purchase comes in a later version).
  > The AI coach screenshot shows the head coach, which is part of Plus; its caption says so.
  > Deleting this account is fine to test; if you do, sign up with any address to continue.
  In a version that sells Plus in the app, replace the "Plus is not sold" line with: "Plus is an
  auto-renewing subscription (Menu → AI this month); the review account already has it, and a
  sandbox purchase works with any sandbox Apple ID."
- **Contact:** the owner's name, phone and email (only Apple sees them).

## App Privacy (the "nutrition label")

Tracking: **No**: nothing is used to track people across other companies' apps or sites, and there
is no advertising SDK, so no App Tracking Transparency prompt.

| Apple's data type | Collected | Linked to the person | Purposes |
|---|---|---|---|
| Contact Info: Name, Email Address | Yes | Yes | App Functionality |
| Health & Fitness: Health, Fitness | Yes | Yes | App Functionality |
| User Content: Photos or Videos | Yes | Yes | App Functionality |
| User Content: Emails or Text Messages (in-app chats) | Yes | Yes | App Functionality |
| User Content: Other User Content (posts, comments, foods, plans) | Yes | Yes | App Functionality |
| User Content: Customer Support (what someone writes to support) | Yes | Yes | App Functionality |
| Identifiers: User ID | Yes | Yes | App Functionality |
| Purchases: Purchase History (the Plus state, bought on the web) | Yes | Yes | App Functionality |
| Usage Data: Product Interaction (which day an account used which part, as counts: `UsageService`) | Yes | Yes | Analytics |
| Diagnostics: Other Diagnostic Data (the scrubbed error log) | Yes | **No** | App Functionality |
| Location, Contacts, Browsing/Search History, Sensitive Info, Financial Info, Device ID, Audio, Gameplay | No | | |

Health data from Apple Health is listed under Health & Fitness; Apple's rule that it is never used
for advertising or sold matches the policy. If crash reporting comes to the iPhone (LP-189 is
Android only), add Diagnostics: Crash Data (not linked).

## Age rating questionnaire (seven steps)

| Step | Question | Answer |
|---|---|---|
| 1 Features | Parental controls | No |
| | Age assurance | No (people confirm 16+ at sign-up; nothing verifies it) |
| | Unrestricted web access | No (the coach's sources open single pages) |
| | User-generated content | Yes (posts, photos, comments) |
| | Social media | Yes (feed, For You, reposts) |
| | Social media disabled for users under 13 | **No** (Yes would mean the app checks ages with Apple's Declared Age Range API and turns social features off for under-13s; it does not) |
| | Messaging and chat | Yes (direct and group chats) |
| | Shared location | No (photos lose their location; becomes Yes if GPS routes can be shared, LP-72) |
| | Advertising | No (becomes Yes with promoted posts, LP-42) |
| 2 Mature themes | Profanity or crude humour, horror/fear | None (members' posts are covered by user-generated content and the Community Rules) |
| | Alcohol, tobacco or drug use or references | **Infrequent** (beer, wine and spirits are in the food database and can be logged or posted) |
| | Dating and relationships | No |
| 3 Medical or wellness | Medical or treatment information | None (no diagnosis or treatment; the coach refers to a doctor) |
| | Health or wellness topics | Yes (calories, weight, training) |
| 4 Sexuality or nudity | all | None (the photo check holds nudity back) |
| 5 Violence | all | None |
| 6 Chance-based | gambling, simulated gambling, contests, loot boxes | None (challenges among friends have no prizes) |
| 7 Additional information | calculated rating | 13+ (2026-12-05) |
| | Age categories and override | **Override to Higher Age Rating: 16+** (required: the terms set a minimum age of 16, and Apple asks the rating to match a EULA's minimum) |
| | Age suitability URL | `https://lifeportal.one/terms` (optional) |

## Export compliance and App Information's other boxes

- **Encryption:** answered by the build (`ITSAppUsesNonExemptEncryption` false: HTTPS through
  Apple's own stack only), so **no encryption documentation** is uploaded.
- **App Store Server Notifications** (Production and Sandbox URLs): empty until Plus is sold in the
  app (LP-71); then RevenueCat's notification address goes in both.
- **App-Specific Shared Secret:** not used; RevenueCat takes an In-App Purchase key (.p8) instead
  (LP-71).

## Releasing

Builds come from CI (`docs/modules/native.md`, "iOS to TestFlight"). Internal testers: team
members in Users and Access; external testers: a group in TestFlight, the first build of each
version through Beta App Review (Test Information: the description, `support@lifeportal.one`, the
privacy URL and the review account above). Then **Add for Review** on the version with this
page's answers.
