# Handoff: wedding photo-sharing site

Written 2026-12-24. This was a planning session only: no code, repository or Firebase project exists yet.

## Goal

A private photo-sharing site for the user's wedding, with the main functions of [flashei.com.br](https://flashei.com.br/) ([their tutorial](https://flashei.com.br/ajuda)) but no limits on guests or photos per guest. The user is an experienced programmer and wants guidance on the gaps.

## Requirements from the user

- Separate events ("festas"), each with a QR code guests scan to get in.
- Guests sign in with Google.
- An admin mode where the couple create events and copy the QR code. Hardcoding their two emails is fine for now.
- Optional photo filters, with the original always kept.
- **No photo may ever be lost.**
- About 15 guests. It needn't scale, but it must not freeze, so image processing should run in parallel or in a worker/function.
- An Instagram-like look, close to flashei's. Details to be decided along the way.

## Status

**Decided by the user**

- Firebase (GCP) for the whole stack, over a VPS or Cloudflare.
- Firebase's free domain, so no domain purchase.

**Proposed, not yet confirmed by the user**

- The photo-processing design below.
- React + Vite frontend.
- São Paulo region (`southamerica-east1`).
- Videos left out of version 1.

**Open questions**

1. What is the Firebase project ID?
2. Fixed filter presets (5-8, recommended) or adjustable sliders?
3. What is the second admin email?
4. When is the wedding? This sets the deadline for testing on real phones.
5. Are videos really out of scope for version 1?

## Domain and sign-in

- Use `<project-id>.firebaseapp.com` in the QR codes, **not** `.web.app`. Keep `authDomain` at the same `firebaseapp.com` address.
- Why: `signInWithRedirect` reads storage from the `authDomain` site. If the app is on another domain, Safari and other browsers that block third-party storage break the sign-in. Source: [Firebase redirect best practices](https://firebase.google.com/docs/auth/web/redirect-best-practices).
- The project ID becomes the URL and can't be changed, so edit the suggested ID when creating the project.
- With a custom domain later: connect it to Firebase Hosting, change `authDomain` to it, and add `https://<domain>/__/auth/handler` to the OAuth redirect URLs.
- Google blocks sign-in inside in-app browsers such as Instagram's. Detect them and ask the guest to open the link in their normal browser.

## Proposed photo processing

Principle: the original is uploaded first and never changed. Every other file is a copy that can be rebuilt from it.

1. The phone creates a `photoId` (UUID) and saves the photo in an IndexedDB queue.
2. It creates `photos/{photoId}` in Firestore with status `uploading` and the chosen filter.
3. It uploads the original straight to Cloud Storage at `originals/{eventId}/{uid}/{photoId}.<ext>`.
4. The finished upload triggers a Cloud Function using `sharp`. It ignores anything outside `originals/` and writes these to `derived/`:
   - a 400px WebP thumbnail for the grid
   - a 1440px WebP for the feed
   - a filtered version, if a filter was chosen
5. The function sets the status to `ready` or `failed`. The feed shows only `ready` photos; the uploader sees their own pending ones.

Other details:

- **Filters:** CSS preview on the phone, final render on the server from a matching preset. This replaced an earlier idea of rendering in the browser, because iOS Safari's canvas limit (about 16.7 million pixels) is below the size of many iPhone photos.
- **Copies:** apply EXIF rotation, and strip GPS and other metadata. The original keeps its metadata.
- **Function settings:** 1-2 GiB memory, retries on, about 10 instances at most.
- **HEIC:** `sharp`'s standard build can't decode it. iOS usually converts to JPEG in the file picker; otherwise keep the HEIC original and make the copies with `heic-convert`.
- **Admin:** a "reprocess" button for failed photos.

## Protecting the originals

- Security rules let guests create originals but never overwrite or delete them. Admin emails are checked in the rules, not only in the frontend.
- Bucket soft delete and object versioning turned on.
- A daily copy to a second location, not yet chosen (another bucket, R2 or Google Drive).
- Download all of `originals/` after the wedding with `gcloud storage cp`.

## Corrections and gaps to settle in the design

These correct or complete what was said in the chat:

- **Closing the tab restarts an upload.** The chat said it would continue. As far as I know, the Firebase web SDK resumes only while the page stays open. After a reload, the queue must upload the saved file again from the start.
- **Retries conflict with create-only rules.** The chat said a retry overwrites the same file, but the rules would reject that. If the file already exists, the client should confirm that and treat the upload as done.
- **Changing a filter later needs its own trigger.** Editing the Firestore document doesn't fire the Storage trigger, and "skip if the copy exists" would block the new render. Use a callable function or Firestore trigger, and put the preset in the output filename.
- **IndexedDB isn't a guarantee.** The browser can clear it, so a photo is safe only once its upload finishes. Show that status clearly.
- **Event access isn't designed yet.** Decide how scanning the QR code makes someone a member, and limit reading of photos to members.

## What was and wasn't checked

- Checked in Firebase's docs: only the redirect sign-in and `authDomain` behaviour.
- From memory, so check before relying on it: prices, free allowances, the Blaze plan requirement for Storage, region details, the iOS canvas limit, and HEIC behaviour.
- The cost estimate (under US$5 in total) assumes about 3,000 photos of 5 MB, roughly 15 GB. Those numbers are my assumption, not the user's.
- flashei's site and tutorial were **not** opened. The user plans to create a free account there to look at the details.

## Next steps

**User, in the Firebase and Google Cloud consoles**

1. Create the project with a carefully chosen ID.
2. Upgrade to the Blaze plan and add a budget alert (US$10 suggested). It only warns; it doesn't stop spending.
3. Confirm the region, then create Firestore and Storage. The region can't be changed afterwards.
4. Turn on Google sign-in and set the OAuth consent screen to "In production".

**Next session**

1. Get answers to the open questions and confirm the processing design.
2. Review flashei's tutorial and the user's notes on its screens.
3. Design the Firestore collections (`events`, `photos`, `users`, plus event membership) and the Storage layout.
4. Write the security rules and test them in the Firebase emulator.
5. Scaffold the app: sign-in, event creation with QR code, upload queue, processing function, then the feed.
6. Before the wedding, test sign-in and uploads on a real iPhone and Android phone, including on a poor connection.
