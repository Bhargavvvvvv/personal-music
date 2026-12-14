# Private cloud setup

The cloud player works independently of the local server. The sign-in page is public. The owner signs in with one verified Google email address. A separate listening link grants read-only guest access to the catalog, covers and audio. Keep the Drive folder restricted and share only that folder with a dedicated Viewer service account. Cloudflare processes the stream and stores metadata and hashed session IDs in D1. No music files are uploaded to GitHub or stored in D1.

Use a Cloudflare personal account and a Google Cloud project with the Drive API enabled. Check the [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/) and [Drive API quotas](https://developers.google.com/workspace/drive/api/guides/quotas) before deployment. This is a personal-use design. Hosting, account quotas and mobile data availability can affect playback.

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

## 3. Supply the five Worker secrets

In the [Cloudflare dashboard](https://dash.cloudflare.com/), select Workers & Pages, then this Worker, Settings, Variables and Secrets. Add each value as an encrypted secret and deploy the settings. Keep keys out of the repo, frontend, screenshots and chat.

| Secret | Value |
| --- | --- |
| `OWNER_EMAIL` | Exact verified email of the single permitted listener |
| `GOOGLE_CLIENT_ID` | Web application client ID |
| `GOOGLE_CLIENT_SECRET` | Web application client secret |
| `DRIVE_FOLDER_ID` | Characters after `/folders/` in the Music folder URL, excluding query parameters |
| `DRIVE_SERVICE_ACCOUNT` | Entire JSON key for the dedicated Viewer service account, as a single JSON string value containing the object text |

For the last entry, use [Service Accounts](https://console.cloud.google.com/iam-admin/serviceaccounts), select the existing account, open Keys and create a JSON key if needed. Store it outside the repository. With a trusted local copy, you can send it directly to the Worker instead of pasting the JSON into the dashboard.

```sh
npx wrangler secret put DRIVE_SERVICE_ACCOUNT --config wrangler.production.jsonc < /private/path/to/your-key.json
```

The Worker parses the JSON object once. Do not surround it with extra quotation marks. Revoke a leaked key immediately and rotate keys when necessary. Use the same Worker name for future deployments.

## 4. Verify

1. Visit the Worker URL in a private browser window. An unauthenticated request to `/api/library` should return 401. A different Google account must be denied.
2. Sign in as the owner and select **Sync library**. Leave the tab open for the initial indexing pass. If interrupted, reload to continue. Only files ending in .flac under the shared folder are listed. Embedded JPEG, PNG or WebP covers are read directly from the FLAC metadata.
3. Test a track, seek and change albums. Open the hosted address on your phone over mobile data and try playback with the computer asleep. Check background playback on the actual device.
4. After adding, deleting or replacing files, use Library's refresh button. A changed catalog reloads the player. Sync is manual. For a deeply nested library, keep the collection under 36 paginated Drive listing requests per sync.
5. To sign out, open Library and select Sign out. Browser sessions last up to 14 days. When changing owners, invalidate existing sessions by running `DELETE FROM sessions` in the D1 console.

Run `npm run deploy` to publish a later build. Database migrations must be applied separately when new migrations are introduced. The local folder server is never part of the Worker bundle.

## Optional guest listening

Apply the 0002 migration and configure a separate high-entropy secret named `LISTENING_KEY` on the Worker. For a fresh install you can generate it without printing it to the terminal.

```sh
openssl rand -hex 32 | npx wrangler secret put LISTENING_KEY --config wrangler.production.jsonc
```

Changing this secret invalidates all links and guest cookies. Keep it independent of the Drive and OAuth secrets. Sign in as owner to manage the one active listening link. Invitations are exchanged for short-lived guest cookies and are never placed in the audio URL. Guests share the owner's Drive and Cloudflare usage quotas. Revoke the link from the player to stop further guest requests.
