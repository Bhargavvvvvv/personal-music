# Public player and private library management

Cloudflare Pages serves the public player. The Worker also serves the app and offers owner sign-in at `/auth/login`. Both homepages let signed-out visitors play all published songs. The Worker checks each public media request against a random publication ID and the indexed Drive version. Only the owner can sync, index files or browse the complete library. Old guest invitations are retired.

Keep the Drive folder restricted and share only that folder with a dedicated Viewer service account. Cloudflare processes the stream and stores metadata, publication IDs and hashed session IDs in D1. Music stays in Drive. Public listeners can still capture the audio, embedded metadata and cover.

Use a Cloudflare personal account and a Google Cloud project with the Drive API enabled. Check the [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and [Drive API quotas](https://developers.google.com/workspace/drive/api/guides/quotas) before deployment. Public traffic consumes account quotas. Playback can stop when limits are reached.

## 1. Prepare Cloudflare

Run these commands from the repository. Sign in to your intended Cloudflare account in the browser.

```sh
npm ci
npx wrangler login
npx wrangler d1 create ttpd-catalog
cp wrangler.jsonc wrangler.production.jsonc
```

If asked whether to edit the tracked configuration automatically, decline. In the ignored `wrangler.production.jsonc`, replace the all-zero `database_id` with the ID from the previous command. Keep the binding named `DB`. If you change the worker name, use that name in the login URL below.

```sh
npx wrangler d1 migrations apply ttpd-catalog --remote --config wrangler.production.jsonc
npm run deploy
```

The first deployment reserves the HTTPS address. The API returns a setup message until all secrets are installed. Record the exact workers.dev URL from Wrangler.

## 2. Configure owner login

In the Google Cloud project, open [Google Auth Platform](https://console.cloud.google.com/auth/overview). Configure branding and add your support contact. For a personal Google account select External, keep the audience in Testing and add your owner Google account as a test user. Use only basic identity and email scopes. The separate service account reads Drive.

Under Clients create a Web application OAuth client. Add the exact Worker URL followed by `/auth/callback` as an authorized redirect URI, for example `https://ttpd-noir.your-subdomain.workers.dev/auth/callback`. Save the client ID and client secret securely. If Google requires a different authorized domain, update the redirect URI to match your actual Worker hostname before using it. See [Google's sign-in guide](https://developers.google.com/identity/openid-connect/openid-connect).

## 3. Supply the Worker secrets

Generate a separate signing key for public audio. Rotating it invalidates current listener cookies and signed URLs. After a rotation, reload the player to start a new session.

```sh
openssl rand -hex 32 | npx wrangler secret put STREAM_KEY --config wrangler.production.jsonc
```

In the [Cloudflare dashboard](https://dash.cloudflare.com/), select Workers & Pages, then this Worker, Settings, Variables and Secrets. Add each value as an encrypted secret and deploy the settings. Keep keys out of the repo, frontend, screenshots and chat.

| Secret | Value |
| --- | --- |
| `OWNER_EMAIL` | Exact verified email of the library owner |
| `GOOGLE_CLIENT_ID` | Web application client ID |
| `GOOGLE_CLIENT_SECRET` | Web application client secret |
| `DRIVE_FOLDER_ID` | Characters after `/folders/` in the Music folder URL, excluding query parameters |
| `DRIVE_SERVICE_ACCOUNT` | Entire JSON key for the dedicated Viewer service account, as a single JSON string value containing the object text |

For the last entry, use [Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts), select the existing account, open Keys and create a JSON key if needed. Store it outside the repository. With a trusted local copy, you can send it directly to the Worker instead of pasting the JSON into the dashboard.

```sh
npx wrangler secret put DRIVE_SERVICE_ACCOUNT --config wrangler.production.jsonc < /private/path/to/your-key.json
```

The Worker parses the JSON object once. Do not surround it with extra quotation marks. Revoke a leaked key immediately and rotate keys when necessary. Use the same Worker name for future deployments.

## 4. Index the library

1. Visit the Worker URL in a private browser window. An unauthenticated request to `/api/library` should return 401. A different Google account must be denied.
2. Open `/auth/login` on the Worker. Sign in as the owner and select **Sync library**. Leave the tab open for the initial indexing pass. If interrupted, reload to continue. Only files ending in .flac under the shared folder are listed. Embedded JPEG, PNG or WebP covers are read directly from the FLAC metadata.
3. Test a track, seek and change albums. Open the hosted address on your phone over mobile data and try playback with the computer asleep. Check background playback on the actual device.
4. After adding, deleting or replacing files, use Library's refresh button. A changed catalog reloads the player. Sync is manual. For a deeply nested library, keep the collection under 36 paginated Drive listing requests per sync.
5. To sign out, open Library and select Sign out. Browser sessions last up to 14 days. When changing owners, invalidate existing sessions by running `DELETE FROM sessions` in the D1 console.

Run `npm run deploy` to publish a later build. Database migrations must be applied separately when new migrations are introduced. The local folder server is never part of the Worker bundle.


## 5. Publish selected tracks

After each sync, review the indexed files in the Cloudflare D1 console for `ttpd-catalog`. Each track starts private. Use the actual ID and version of each approved file in the update. Only publish music and artwork you have permission to share.

```sql
SELECT id, version, name, public_id IS NOT NULL AS published
FROM tracks WHERE metadata IS NOT NULL ORDER BY name;

UPDATE tracks SET public_id = lower(hex(randomblob(16)))
WHERE id = 'approved-track-id' AND version = 'approved-version'
  AND metadata IS NOT NULL AND public_id IS NULL;
```

To stop new requests for one track, run the following query with its Drive ID. Existing downloads and buffered audio may still play.

```sql
UPDATE tracks SET public_id = NULL WHERE id = 'track-to-withdraw';
```

Syncing a changed version clears publication for that track. A removed file leaves the catalog on sync. Visit the Worker with `?preview` to see the signed-out catalog while signed in.

## 6. Deploy the public address

This project uses [ttpd.pages.dev](https://ttpd.pages.dev/) and [the Worker](https://ttpd-noir.b31461668.workers.dev/). Set the project name and the Worker service in `pages/wrangler.jsonc`. Match the production hostname in `pages/functions/api/public/[[path]].ts`. Only the production Pages hostname serves the public API. The Pages Function uses a service binding so browser requests stay on the same origin. Credentials stay on the Worker.

When upgrading an existing deployment, copy the `ratelimits` section from `wrangler.jsonc` into the ignored production configuration. Use namespace numbers unique to this app in your account.

```sh
npm run deploy
npm run deploy:pages
```

## 7. Check public listening

The catalog sets a signed, first-party, HttpOnly session cookie. Native audio requests start a 15-minute signed URL bound to that cookie, origin and track. The player renews it proactively on resume or seek after eight minutes. The Worker returns up to 4 MiB of unchanged FLAC data per range request, with a second segment required even for small files. Owner playback uses the separate authenticated API.

Public playback requires cookies and browser fetch metadata. The Worker checks same-origin requests, blocks outside embeds and rejects ordinary document navigations to media URLs. The session, signatures and range checks discourage casual copying. A listener who controls their browser can still save or reconstruct the bytes.

Cloudflare applies approximate limits at each location. Each listener gets 40 requests per minute for each of audio ranges, starts and artwork. Catalog requests are limited to 40 per minute per IP, with an overall 240 public requests per minute per IP. A 429 response asks the browser to retry after one minute. Shared networks can hit these thresholds. See [rate limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) and [Pages Functions usage](https://developers.cloudflare.com/pages/functions/pricing/). More segments increase request counts. Drive and Cloudflare quotas still apply.

Test both sites in a private window. Check that the library only lists published tracks, covers load, playback and seeking work, and sync is unavailable. The sites keep separate browser favourites, playback positions and cookies.

With the matching Playwright browser binaries installed, run the signed-out checks on both production sites. Set `PLAYER_URL` to target one site. These tests use network data and consume a small amount of quota.

```sh
npm run test:protected
WEBKIT=1 npm run test:protected
```
