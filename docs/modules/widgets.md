# Widgets (LP-143)

The phone's home-screen and lock-screen widgets: **Today's food** (calories left as a ring,
protein, the logging streak; on a wide Android widget or the iPhone's medium size also the next
workout) and **Next workout** (the next planned workout, this week's count, the week streak).

## Data flow

```
GET /widgets/today?today=  →  web app (lib/native-widgets.ts)  →  LpWidgets plugin  →  widget
                                                                   iOS: App Group defaults
                                                                   Android: SharedPreferences
```

- **The widgets never call the API.** They hold no token and draw only what the app last handed
  over (`WidgetSnapshot`, `libs/shared/types/src/lib/widgets.ts`). The app refreshes them when it
  opens or comes back, when it goes to the background, a few seconds after a write to food,
  training, programmes or a coach card (`onSuccessfulWrite`), and after a confirmed sign-in.
  Signing out (and a revoked session) clears them.
- **The day rolls over in the widget.** The snapshot carries `day` and `dayStartHour`; once the
  diary day has moved on, the food part shows an empty day (yesterday's streak kept if yesterday
  was logged) until the app refreshes it. iOS schedules an entry at the rollover; Android redraws
  every 30 minutes (`updatePeriodMillis`).
- **`GET /widgets/today`** (`apps/api/src/widgets/widgets.module.ts`) is `@AsPerson()`: a widget is
  the phone owner's, so acting as a page never changes it. Each part is present only when its
  module is on. Food: `NutritionService.summary()` plus `loggedDays()`, with the streak counted to
  today, or to yesterday while today is empty (an empty morning does not break it). Training:
  `TrainingSummaryService.summary()` (open workout, next plan workout, this week) and
  `TrainingPortalService.weekStreak()`. No collection of its own.
- Taps open `https://lifeportal.one/nutrition` or `/training`, which the app routes like any link
  to its own site (`appUrlOpen`, `inAppPath`).

## Native

- **iOS**: the widgets live in the existing `LiveWorkout` extension's bundle
  (`LiveWorkout/LpHomeWidgets.swift`); `App/LpWidgetData.swift` (both targets) holds the snapshot
  type and the App Group store `group.one.lifeportal.app` (entitlement on the app and the
  extension); `App/LpWidgetsPlugin.swift` writes it and reloads timelines only when it changed.
  Families: small, medium, and the lock screen's circular, rectangular and inline.
- **Android**: `LpTodayWidget` and `LpWorkoutWidget` (`AppWidgetProvider`, `RemoteViews`), the ring
  drawn as a bitmap, colours in `res/values(-night)/lp_widgets.xml` so they follow dark mode;
  `LpWidgetData` stores and parses the snapshot; `LpWidgetsPlugin` writes it and redraws. Android
  phones have no lock-screen widgets.

## Privacy

The widgets show today's calories, protein, the streak and the next workout wherever the person
puts them, the lock screen included; the privacy policy says so. Nothing else is handed over, and
nothing about money or other people.
