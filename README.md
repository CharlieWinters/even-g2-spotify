# Even G2 Spotify Remote (PoC)

A heads-up Spotify remote for Even Realities G2. Shows the current track on the
glass and maps touchpad/ring gestures to playback controls via the **Spotify Web
API**. The glasses never talk to the phone's Spotify app directly — they command
whatever Spotify Connect device is active (usually the phone) through Spotify's
cloud.

> **This is a proof of concept.** Its first job is to answer one question: does
> the OAuth **PKCE** flow survive the Even Hub WebView? Get auth working, confirm
> now-playing renders, then build out from there.

## Gestures

| Gesture | Action |
|---|---|
| Tap | Play / pause |
| Swipe up | Next track |
| Swipe down | Previous track |
| Double-tap | Exit app |

## One-time Spotify setup

1. Go to <https://developer.spotify.com/dashboard> and **Create app**.
2. Copy the **Client ID** into `src/config.ts` (`SPOTIFY.clientId`). No client
   secret is needed — this app uses PKCE.
3. Add a **Redirect URI**. It must match exactly what the app uses. Run the dev
   server (below) and the page prints the value to register — copy it verbatim.
   For local dev that's `http://127.0.0.1:5173/`.
   - Spotify requires HTTPS or a loopback IP. Use `http://127.0.0.1:5173`, **not**
     `http://localhost:5173` (plain `localhost` is rejected).
4. Playback **control** (play/pause/next) requires **Spotify Premium**. Reading
   now-playing works on free accounts.

## Run

```bash
npm install
npm run dev            # then open http://127.0.0.1:5173
```

In the browser preview: press **Connect Spotify**, authorize, and you'll come
back to a now-playing readout (start playback somewhere first so there's an
active device). The on-screen buttons / arrow keys stand in for glasses gestures.

## Deploy to GitHub Pages (HTTPS)

Spotify only accepts redirect URIs that are **HTTPS** or loopback (`127.0.0.1`).
The Even WebView serves the packed app from a plain-HTTP LAN origin, which is
neither — so OAuth can't run there directly. The fix: host the static build on
HTTPS (GitHub Pages) and have the WebView hand off to it.

1. Create a GitHub repo and push this project to `main`.
2. Repo **Settings → Pages → Build and deployment → Source: GitHub Actions**.
   The included workflow (`.github/workflows/deploy.yml`) builds and publishes
   `dist/` on every push to `main`.
3. Your app will be live at `https://<user>.github.io/<repo>/`. Add that exact
   URL (with trailing slash) to the Spotify dashboard's **Redirect URIs**.
4. Open the Pages URL in a browser and click **Connect** — this proves the full
   PKCE + token + now-playing flow on HTTPS, independent of the glasses.

The relative `base` in `vite.config.ts` makes the build work from the project
subpath, and auth uses only query params (no path routing), so no SPA-fallback
config is needed.

### On the glasses

```bash
npm run pack           # build the .ehpk to sideload
```

For the sideloaded app to use the secure hosted build, set `HOSTED` in
`index.html` to your Pages URL, then `npm run pack`. When launched inside the
Even WebView, the packed entry redirects to the HTTPS build before the app
boots. **Two things to verify on-device** (the remaining unknowns): that the
WebView follows the redirect to the hosted origin, and that the SDK bridge
(`window.flutter_inappwebview`) still works once there.

Auth itself happens once in the WebView/phone browser; the refresh token is
persisted via the SDK's local storage, so later sessions reuse it. If unlinked,
the glass shows "Open this app on your phone to connect Spotify."

## What to verify (the PoC's whole point)

- [ ] The Spotify consent redirect returns cleanly **inside the Even Hub WebView**
      (this is the main unknown — it works in a normal browser).
- [ ] `fetch` to `accounts.spotify.com` / `api.spotify.com` is allowed from the
      WebView (no CORS / navigation blocking).
- [ ] The persisted refresh token survives a glasses session restart.

If the in-WebView redirect proves awkward, the fallback is a tiny backend to do
the token exchange/refresh, with the glasses app calling that instead.

## Layout

| File | Role |
|---|---|
| `src/config.ts` | Client ID, scopes, endpoints, redirect URI |
| `src/pkce.ts` | PKCE verifier/challenge (Web Crypto) |
| `src/spotify.ts` | Auth, token refresh/persistence, Web API calls |
| `src/storage.ts` | Token store (SDK storage on glasses, `localStorage` in browser) |
| `src/display.ts` | Glass text rendering |
| `src/ui.ts` | Browser-preview mirror + Connect button |
| `src/main.ts` | Bridge wiring, gesture routing, poll/render loops |
