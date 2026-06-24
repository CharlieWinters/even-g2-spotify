/**
 * Static configuration for the Spotify remote PoC.
 *
 * You must register your own app at https://developer.spotify.com/dashboard,
 * paste its Client ID below, and add the exact redirect URI that this app logs
 * to the console on first load to the dashboard's "Redirect URIs" list. Spotify
 * requires redirect URIs to be HTTPS or a loopback IP (http://127.0.0.1:PORT) —
 * plain "localhost" is rejected, so run dev at http://127.0.0.1:5173.
 */
export const SPOTIFY = {
  /** From the Spotify developer dashboard. No client secret — PKCE is used. */
  clientId: "6386d0adb3a74bb99d6a0c5b558b5587",

  /** Minimum scopes for read + control of playback. */
  scopes: ["user-read-playback-state", "user-modify-playback-state", "user-read-currently-playing"],

  authorizeUrl: "https://accounts.spotify.com/authorize",
  tokenUrl: "https://accounts.spotify.com/api/token",
  apiBase: "https://api.spotify.com/v1",
} as const;

export const CONFIG = {
  /** How often to refresh the now-playing readout. */
  pollIntervalMs: 3000,
  /** How often to flush text to the glass (mirrors VoiceID's throttle). */
  displayIntervalMs: 500,
} as const;

/**
 * The redirect URI Spotify sends the user back to after authorizing. We use the
 * page's own origin+path so it adapts to wherever the app is served (dev host,
 * simulator, or the Even Hub WebView). Whatever this resolves to MUST be
 * registered verbatim in the Spotify dashboard.
 */
export function redirectUri(): string {
  // Directory of the current page — strip any filename (e.g. index.html) and the
  // query/hash so the value is identical whether the app is opened as
  // ".../even-g2-spotify/" or ".../even-g2-spotify/index.html". This must match a
  // Redirect URI registered in the Spotify dashboard EXACTLY (trailing slash included).
  const dir = location.pathname.replace(/[^/]*$/, "");
  return location.origin + dir;
}
