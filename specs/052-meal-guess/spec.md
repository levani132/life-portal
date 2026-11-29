# Spec 052: The meal guess (AI from a photo)

**Board:** LP-37 · **Epic:** Food · **Status:** built; the model is chosen from real photos

## Why

Logging a plate should be one photo. The owner wants the best accuracy per dollar, so the model is
a setting, and both Anthropic and OpenAI are compared on the same photos before choosing.

## What people see

1. In the Food camera, the shutter (or a library photo). The first time: "Read this meal with AI?"
   naming the company; **Read it**, Search or Retake. After that, it reads straight away.
2. "Reading your meal…", then **Your meal, as the AI saw it**: each food with its amount (editable),
   a tick, and where its numbers come from (your food, a world database food, or "AI estimate"),
   kcal and protein, the meal, and the total. **Log it** logs the ticked ones; the camera says
   "Logged N foods".
3. Off (no model chosen): the shutter says the feature is coming and offers search. 30 photos a
   day; past that, search.

## The developer (Menu → Meal guess (AI))

- Choose the model or Off; models without a key on the server cannot be chosen.
- Compare: one photo through the ticked models, side by side: items, amounts, confidence, cost per
  photo and per 1,000, time, tokens.
- The last 30 days by model: photos, cost per photo, total.

## Rules

- The model names foods and amounts; the database supplies the numbers; the model's own figures
  only where nothing matches, labelled. Nothing is logged without the person's confirmation;
  entries say "Estimated by AI from a photo".
- The photo: re-drawn at 1024 px on the phone, JPEG checked and stripped on the server, sent once,
  never stored. Consent per provider, sent with each request, required by the API.
- Counts and costs only (`meal_guess_daily`, no person); today's count per person for the limit.
- Pages cannot use it. Prices live beside the date they were read.

## Tests

- Domain: cost in micro-dollars; the answer is cleaned and clamped.
- Integration: off until chosen; developer-only settings and comparison; consent, JPEG and limit
  checks; matching to own food, world catalogue, estimate; metadata stripped; daily totals hold no
  person.
- Screen: the camera's photo → consent → review → corrected amount logged, one item left out;
  the second photo reads without asking.
