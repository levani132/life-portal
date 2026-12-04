# Android notifications (LP-134)

The code is in place and off until these two things exist. Neither is a secret you paste into
chat: the JSON key goes straight into Render.

## 1. Firebase project and the app's config file

1. <https://console.firebase.google.com> → **Add project**. Either pick the existing Google Cloud
   project `lifeportal-play` or create a new one (see step 2 for why it matters). Analytics: off.
2. **Add app → Android**, package name `one.lifeportal.app`, nickname LifePortal. The SHA-1 is not
   needed for messaging.
3. Download **`google-services.json`** and put it at
   `apps/mobile/android/app/google-services.json`, then commit it. It identifies the Firebase
   project (its API key is restricted to this app and is not a secret), and the build applies the
   Google services plugin only when the file is there.

## 2. A key the API sends with

Firebase → Project settings → **Service accounts** → **Generate new private key**. A JSON file
downloads.

- If Google refuses ("key creation is disabled"), the project is under the organisation whose
  policy forbids key files (the Play upload uses keyless federation for that reason; Render cannot).
  Either allow keys for this one project (Google Cloud console → IAM → Organization policies →
  *Disable service account key creation* → Manage policy → Override → Off, on this project only),
  or make the Firebase project outside the organisation.
- On Render → the API → Environment, add `FCM_SERVICE_ACCOUNT_JSON` with the file's whole
  contents (one line is fine). Then delete the downloaded file.

The API checks the variable at boot and refuses to start with a malformed one.

## 3. Check

1. Build the Android app (Actions → native, or Android Studio) with the file committed.
2. In the app: Menu → Notifications → **Turn on notifications** → allow. "This device receives
   your notifications" appears and Devices lists "Android app".
3. From another account, like one of your posts or send a message, with the app closed: the
   notification arrives in the right channel (Settings → Apps → LifePortal → Notifications shows
   Messages, People and posts, Badges and tournaments, Reminders); tapping it opens the post or
   chat. A second like on the same post replaces the first notification.
4. Sign out: the device disappears from the list and no more notifications arrive.
