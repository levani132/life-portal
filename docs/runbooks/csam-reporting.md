# Apparent child sexual abuse material (CSAM): what the reviewer does

For whoever reviews the moderation queue (Menu → Review queue). It covers any photo or video in a post,
a comment's post, a chat message, a profile photo or a wallpaper that appears to sexually abuse or
exploit a child. The community rules promise the result: "It is removed, the account is closed,
and it is reported to the authorities" (`apps/web/src/app/rules`). How posts are held and what
the queue can do: `docs/modules/moderation.md`.

**Do not open, download, copy, forward or screenshot the material** beyond the one look needed
to decide, and the one upload the report needs (step 4). Possessing or sharing it is a crime
even for a reviewer: it is sent only to the authorities, and never kept on your devices.

## 1. Keep it hidden, not removed

- If it is in the queue, it is already **held** (hidden from everyone but its author). Leave it
  held: do **not** press **Remove**, because Remove erases the files and they are the evidence.
- If it is not held (found any other way): suspend the account now (step 3), which hides
  everything the account posted from everyone at once.
- Do not press **Keep**.

## 2. Preserve the evidence (90 days)

Write down, in a private note that is not the photo itself:

- the post or message id and its link (`/posts/<id>`, or the conversation id);
- the account's id, username, display name and email (shown on the queue item; Menu → People);
- the date and time it was posted, and the date you saw it;
- why it was in the queue (the check's categories, or the reports and their reasons).

The files stay in our storage while the post is held and the account is suspended: a suspended
person cannot sign in, so they cannot delete the post or the account. Keep everything for
**90 days** from the report, or longer if the police or NCMEC ask in writing; their request wins.

## 3. Close the account

**Suspend the account** on the queue item (or Menu → People, or `POST /auth/accounts/:id/suspend`). Every session
ends and every post, comment and message of theirs disappears for everyone. Nothing is deleted.

Suspension emails the person. Write the reason as **"A serious breach of the community rules."**
and nothing more: never say it was reported, to whom, or what was found, so the person is not
warned before the authorities act.

## 4. Report it, the same day

1. **NCMEC CyberTipline**, through the registered service's secure reporting form
   (report.cybertip.org/cybertip/login; registered 2026-12-09). The login is in the
   password-protected document NCMEC emailed to the owner: it stays with the owner, never in the
   repository, a chat or the board. NCMEC takes reports from services anywhere and
   passes them to the police of the country concerned. Give what step 2 recorded and the account's
   email, and upload the file as the form asks: open it from the queue item, save it only to
   upload it, and delete it from the device (and its trash) as soon as the report is sent. Keep
   the report number it gives you.
2. **Georgia's Ministry of Internal Affairs** (police.ge; 112 if a child may be in danger now):
   the Cybercrime Division of the Central Criminal Police. Give the same facts and the NCMEC
   report number. Keep their reference.

Write both reference numbers into the private note from step 2.

## 5. Afterwards

- After 90 days, and only when no authority has asked to keep it, press **Remove** on the post
  (this erases its files) and leave the account suspended. Deleting the account later removes
  everything else, as for any account.
- If an authority asks for more, answer through them; do not contact the person.
- Tell the owner that a report was made. Name no person and no post in any chat or on the board:
  the reference numbers are enough.

## Known images: matched automatically (LP-262)

When Microsoft PhotoDNA is switched on (`docs/modules/moderation.md`), a photo that matches known
material is handled by the app before anyone looks: the post is hidden for good (it cannot be
kept, and the queue never shows its photos), the account is suspended with the neutral reason,
the evidence is recorded, and you get an urgent email naming no one. Steps 1 and 3 are done for
you. In the queue, "Matched known child abuse material" lists each with Microsoft's details (the
database, its category, the match id and tracking id): put them in the report (step 4), which
for a match needs **no look at the photo**. Then press **Mark reported**: it only records that
you filed the reports and takes the item off the queue; the app sends nothing to anyone. A match
from the source "Test" is Microsoft's harmless test image (the queue says so, with **Clear
test**): nothing to report. Steps 2 and 5 are as
above. A match on a profile photo or wallpaper is the same, without a post. A match on a photo sent in a
chat (when chat checking is on, LP-268) was never delivered: the queue names the chat, and its
files are kept as evidence.

Material that is not already known still arrives through the photo check (nudity) or a
`child_safety` report, which holds a post on the first report; then this procedure starts at step 1.
