# The Tortured Playlists Department

A personal FLAC player in the Manuscript Noir design. The player runs in a browser and uses a single audio element. The server reads metadata and streams the original FLAC bytes with HTTP range support. The quality display describes the source file. Device mixing, output hardware and wireless codecs can change what reaches the headphones.

## Listen locally

Use Node 22.13 or later and run `npm ci`. Set the root folder for one launch with

```sh
MUSIC_DIR="$HOME/Music" npm start
```

For multiple roots, create `music.local.json` in the project directory with an array of absolute folder paths, then run `npm start`.

```json
["/path/to/one/album", "/path/to/another/folder"]
```

Open [the local player](http://127.0.0.1:4313). The local server listens on this computer only. It has no login and must stay on loopback. Keep your audio outside the project. Local files, build output and local configuration are excluded from Git. For development, stop the local server and run `npm run dev` instead.

## Using the player

- Tap the cover to show or hide the record. Select a track or use Play to start.
- Library contains Albums, Songs and Favourites. The refresh icon scans for new music. Album playback follows disc and track tags.
- Tap the list arrow beside a song to move it to the next position. Shuffle changes the order. Repeat loops the current song.
- The heart, playback position, queue and vinyl preference are saved in this browser. Favourites and progress are device-specific. A hosted sign-out clears this browser's favourites and playback session.
- Space toggles playback and the arrow keys seek ten seconds when focus is outside the controls. Supported devices can also use system media controls.
- The cover and play control use quartic superellipse corners. CSS handles browsers with native support. A sampled mask matches the G3 joins on other browsers.
- Add the hosted URL to your phone's home screen for standalone mode. Playback requires network access.

## Share a listening link

On the hosted player, sign in as the owner and tap the chain icon in the header. Choose **Create listening link** if needed, then **Copy link**. Share that full address, including the fragment. Visitors can play all indexed tracks without a Google account. The invitation includes future additions to the library. It can be forwarded, and listeners can save the original audio, so share only music you have permission to distribute.

The address bar clears the invitation after it opens. The browser has guest access for 24 hours, then the listener can reopen the same link. **Revoke link** stops new requests from that link and its guests, including previously opened sessions. Audio already buffered or saved is unaffected. Creating another link never restores the old one.

## Host it while the computer is off

See [Cloud setup](DEPLOY.md). A single Cloudflare Worker serves the built app and the authenticated API on the same origin. It uses D1 for the index and session records. Music stays in a restricted Google Drive folder. Pushing this repository does not publish the app.

## Checks

```sh
npm run build
npm test
npx wrangler deploy --dry-run
```

The tests use synthetic FLAC metadata, SQLite and simulated Google endpoints. For an additional headless Chromium test against a running local player with at least two tracks, set `CHROMIUM_PATH` to a Chromium executable and run `npm run test:playback`. It uses a fresh browser context with muted audio.
