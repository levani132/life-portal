/**
 * Spec 049: what the board starts with. The epics are the app's areas; the tests are whole
 * workflows a person would do, short enough to read in one go, covering what existed when the
 * board was made (2026-11-28). Details are added to a task afterwards, as comments.
 */
export const SEED_EPICS: { key: string; name: string; description: string }[] = [
  { key: 'platform', name: 'Platform', description: 'Signing up and in, setup, settings, themes, the installed app, notifications.' },
  { key: 'food', name: 'Food', description: 'Logging food, foods and brands, recipes, meal plans, targets, Apple Health.' },
  { key: 'training', name: 'Training', description: 'Workouts, plans, exercises, records, levels, ranks, tournaments.' },
  { key: 'social', name: 'Social', description: 'Posts, the feed, likes and comments, friends, search.' },
  { key: 'messages', name: 'Messages', description: 'Chats and sharing posts in them.' },
  { key: 'portal', name: 'Portal', description: 'Your portal: widgets, wallpaper, the open view for visitors.' },
  { key: 'pages', name: 'Pages', description: 'Pages, acting as a page, co-managers, insights.' },
  { key: 'assistants', name: 'Assistants', description: 'The assistant connector and the assistants that run pages.' },
  { key: 'offline', name: 'Offline', description: 'Using food, training and social with no connection, and syncing later.' },
  { key: 'money', name: 'Money', description: 'Cash flow, debts, stocks, items, personal plans, projects (the owner’s modules).' },
];

export const SEED_TESTS: { epic: string; title: string; description: string }[] = [
  // ---- platform
  {
    epic: 'platform',
    title: 'Sign up, verify the email and finish setup',
    description:
      'With a new email address: sign up, tick health information, open the link in the verification email, then go through setup to the end (modules, privacy, Home). You land on Home with the modules you chose.',
  },
  {
    epic: 'platform',
    title: 'Forgot password, then sign in again',
    description: 'Sign out, use "Forgot password", set a new one from the email link, and sign in with it. The old password no longer works.',
  },
  {
    epic: 'platform',
    title: 'Install the app on a phone and get a notification',
    description:
      'Add the app to the home screen (iPhone and Android), open it from there, allow notifications, and have someone like your post. The notification arrives and opens the post.',
  },
  {
    epic: 'platform',
    title: 'Light, dark and themes',
    description: 'Switch between light and dark (Settings → Appearance) and walk through Home, Food, Training and your portal in both. Nothing is hard to read or the wrong colour.',
  },
  // ---- food
  {
    epic: 'food',
    title: 'Log a day of food',
    description:
      'Log breakfast, lunch, dinner and a snack: search a food, scan a barcode if you can, create a new food with its numbers, and log several foods to two meals in one go. The rings and the day total add up.',
  },
  {
    epic: 'food',
    title: 'Edit and remove a meal, and move between days',
    description: 'Change the amount of a logged food, remove another, and go back a day and forward again. Past days keep their numbers.',
  },
  {
    epic: 'food',
    title: 'Make a recipe and log it',
    description: 'Create a recipe with a method and servings, log half of it to dinner, then open the group in the day and change one of its foods.',
  },
  {
    epic: 'food',
    title: 'Follow a meal plan',
    description: 'Save a meal plan from a page or make one, follow it, and check that its planned food shows in each meal and the targets change to the plan’s.',
  },
  {
    epic: 'food',
    title: 'Targets, weigh-ins and Apple Health',
    description:
      'Fill in the food profile, add a weigh-in, check the targets. On an iPhone, connect Apple Health and sync: steps and active energy appear and the day’s target moves.',
  },
  // ---- training
  {
    epic: 'training',
    title: 'Do a full workout',
    description:
      'Start a workout from a plan, log sets for three exercises (weight and reps), use the rest timer, swap one exercise, add a superset, and finish. The recap shows the workout and any new record.',
  },
  {
    epic: 'training',
    title: 'Make a training plan and an exercise',
    description: 'Create an exercise with a photo, build a plan with two workouts using it, start the next workout from the plan, then edit the plan.',
  },
  {
    epic: 'training',
    title: 'History, records, level and ranks',
    description: 'Open History and a past workout, an exercise’s records and statistics, your level and the strength ranks. The numbers match the workouts you did.',
  },
  // ---- social
  {
    epic: 'social',
    title: 'Post with photos and food',
    description: 'From the + button: take or choose two photos, attach a food or recipe, write a caption, pick who sees it and post. It shows on your portal and in the feed of someone allowed to see it.',
  },
  {
    epic: 'social',
    title: 'Like, comment, reply and repost',
    description: 'On someone else’s post: like it, comment, reply to a comment, like a comment, repost it and share it to a chat. The author is notified of each.',
  },
  {
    epic: 'social',
    title: 'Friends and search',
    description: 'Find someone in Search, send a friend request, accept it from the other account, then remove the friend and block them. Blocking hides each from the other.',
  },
  {
    epic: 'social',
    title: 'For You and Following',
    description: 'Open Home’s For You and Following, scroll to the end, hide a post with "Not interested", and set interests in Settings. The feed changes accordingly.',
  },
  // ---- messages
  {
    epic: 'messages',
    title: 'Chat with a friend',
    description: 'Start a chat, send messages both ways with the chat open and closed, share a post into it and open it from there. Notifications come only when the chat is not open.',
  },
  // ---- portal
  {
    epic: 'portal',
    title: 'Arrange your portal and choose who sees what',
    description:
      'Share Food and Training (Privacy and sharing), hold a widget to arrange the portal, change sizes, open each widget, and use "View as" friend and stranger. Each audience sees only what it should.',
  },
  {
    epic: 'portal',
    title: 'Wallpaper on the portal and Home',
    description: 'Pick a preset wallpaper, then your own photo, then none. Check your portal, someone else’s and Home, in light and dark, while scrolling and pulling to refresh.',
  },
  {
    epic: 'portal',
    title: 'Open a portal without an account',
    description: 'Make your portal public and findable, then open lifeportal.one/@yourname in a private window. You see the public widgets and two posts, then the join popup.',
  },
  // ---- pages
  {
    epic: 'pages',
    title: 'Create a page and act as it',
    description: 'Create a page, give it a photo and wallpaper, hold the Portal tab to switch to it, post as it, and switch back. Notifications for the page follow the setting you chose.',
  },
  {
    epic: 'pages',
    title: 'Co-managers, owner and insights',
    description: 'Invite another account to manage your page, accept it there, make them owner, and check the page’s insights (views, likes, follows) from both accounts.',
  },
  // ---- assistants
  {
    epic: 'assistants',
    title: 'Connect an assistant and log food with it',
    description: 'Connect ChatGPT or Claude from Menu → AI assistant connections, ask it to log a meal and to show today, and check the food appears in the app.',
  },
  {
    epic: 'assistants',
    title: 'An assistant runs a page',
    description: 'Allow assistants to manage pages, mark a page "run with AI", and have the assistant schedule a post. Menu → Pages shows it under "Coming up", and it is posted on time.',
  },
  // ---- offline
  {
    epic: 'offline',
    title: 'Log a workout and food with no connection',
    description: 'Turn on airplane mode, log a meal and a whole workout, like a post, then turn the connection back on. Everything syncs, and nothing is logged twice.',
  },
  {
    epic: 'offline',
    title: 'Resolve a sync conflict',
    description: 'Edit the same set on two devices, one of them offline, then reconnect. The sync sheet asks which to keep, and keeps exactly that.',
  },
  // ---- platform, account
  {
    epic: 'platform',
    title: 'Download your data and delete the account',
    description: 'On a test account with posts, food and workouts: download your data (it opens and holds them), then delete the account. You cannot sign in again and its posts are gone.',
  },
  {
    epic: 'platform',
    title: 'Report a bug by shaking the phone',
    description: 'With shake to report turned on, shake the phone on any screen, write what went wrong and send it. It appears on this board as a bug with the screen it came from.',
  },
  // ---- money
  {
    epic: 'money',
    title: 'Money: cash flow and a payment',
    description: 'Add income and expenses, log a payment (or send a bank message through the Shortcut), and check the free-money figure and the month’s projection.',
  },
  {
    epic: 'money',
    title: 'Debts, stocks and items',
    description: 'Add a loan with its payment plan, a share holding with a target price and an item to sell, and check Home’s cards and the scenarios.',
  },
];
