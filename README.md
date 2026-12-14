# The Tortured Playlists Department

[Open the player](https://ttpd.pages.dev/) to listen to published tracks without an account. On the [Worker site](https://ttpd-noir.b31461668.workers.dev/), the owner can also sign in through Library to sync Google Drive and play unpublished tracks.

The FLAC player uses the Manuscript Noir design. The player runs in a browser and uses a single audio element. The server reads metadata and streams the original FLAC bytes with HTTP range support. The quality display describes the source file. Device mixing, output hardware and wireless codecs can change what reaches the headphones.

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
- Library contains Albums, Songs and Favourites. The refresh icon scans for new music in the local and owner views. Album playback follows disc and track tags.
- Tap the list arrow beside a song to move it to the next position. Shuffle changes the order. Repeat loops the current song.
- The heart, playback position, queue and vinyl preference are saved in this browser. Favourites and progress are device-specific. A hosted sign-out clears this browser's favourites and playback session.
- Space toggles playback and the arrow keys seek ten seconds when focus is outside the controls. Supported devices can also use system media controls.
- The cover and play control use quartic superellipse corners. CSS handles browsers with native support. A sampled mask matches the G3 joins on other browsers.
- Add the hosted URL to your phone's home screen for standalone mode. Playback requires network access.

## Host it while the computer is off

See [Cloud setup](DEPLOY.md). Cloudflare Pages hosts the public player. The Worker serves the same player, streams published audio from a restricted Google Drive folder and handles owner sign-in. D1 stores the index, publication IDs and owner sessions. New uploads stay private until published. Public playback uses an anonymous first-party cookie, expiring signed URLs and bounded FLAC ranges. Rate limits and hotlink checks deter casual copying. Public listeners can still capture the audio. Pushing this repository does not publish the app.

## Checks

```sh
npm run build
npm test
npx wrangler deploy --dry-run
```

The tests use synthetic FLAC metadata, SQLite and simulated Google endpoints. For an additional headless Chromium test against a running local player with at least two tracks, set `CHROMIUM_PATH` to a Chromium executable and run `npm run test:playback`. It uses a fresh browser context with muted audio.
