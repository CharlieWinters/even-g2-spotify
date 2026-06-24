/**
 * Spotify Web API client with PKCE auth and token persistence.
 *
 * Auth lifecycle:
 *   1. `beginAuth()` redirects the browser to Spotify's consent page.
 *   2. Spotify redirects back with `?code=…`; `handleRedirect()` exchanges it
 *      for access + refresh tokens and stores them.
 *   3. `accessToken()` transparently refreshes when the access token expires.
 *
 * Playback control targets whatever Spotify Connect device is currently active
 * (typically the Spotify app on the phone) — this client never touches that app
 * directly, only the cloud API.
 */
import { SPOTIFY, redirectUri } from "./config.ts";
import { createVerifier, challengeFromVerifier, createState } from "./pkce.ts";
import type { KeyValueStore } from "./storage.ts";

const KEY = {
  refresh: "spotify.refresh_token",
  access: "spotify.access_token",
  expires: "spotify.expires_at",
  verifier: "spotify.code_verifier",
  state: "spotify.auth_state",
} as const;

export interface NowPlaying {
  track: string;
  artist: string;
  isPlaying: boolean;
  hasDevice: boolean;
}

export class SpotifyClient {
  private accessTok: string | null = null;
  private refreshTok: string | null = null;
  private expiresAt = 0; // epoch ms

  constructor(private readonly store: KeyValueStore) {}

  /** Load any persisted tokens. Call once at startup. */
  async init(): Promise<void> {
    this.refreshTok = await this.store.get(KEY.refresh);
    this.accessTok = await this.store.get(KEY.access);
    const exp = await this.store.get(KEY.expires);
    this.expiresAt = exp ? Number(exp) : 0;
  }

  /** True once we have a refresh token (i.e. the user has linked Spotify). */
  get isAuthed(): boolean {
    return this.refreshTok !== null;
  }

  // ---- auth ---------------------------------------------------------------

  /** Redirect to Spotify's consent screen (browser/WebView context only). */
  async beginAuth(): Promise<void> {
    if (SPOTIFY.clientId.startsWith("PASTE_")) {
      throw new Error("Spotify clientId not set in src/config.ts");
    }
    console.info("[spotify] beginAuth → redirecting to consent; redirect_uri =", redirectUri());

    const verifier = createVerifier();
    const state = createState();
    await this.store.set(KEY.verifier, verifier);
    await this.store.set(KEY.state, state);

    const params = new URLSearchParams({
      client_id: SPOTIFY.clientId,
      response_type: "code",
      redirect_uri: redirectUri(),
      code_challenge_method: "S256",
      code_challenge: challengeFromVerifier(verifier),
      scope: SPOTIFY.scopes.join(" "),
      state,
    });
    location.assign(`${SPOTIFY.authorizeUrl}?${params.toString()}`);
  }

  /**
   * If the current URL carries an auth `code`, exchange it for tokens and strip
   * the query so a reload doesn't re-trigger. Returns true if a code was
   * processed (successfully or not).
   */
  async handleRedirect(): Promise<boolean> {
    const url = new URL(location.href);
    const code = url.searchParams.get("code");
    const returnedState = url.searchParams.get("state");
    const error = url.searchParams.get("error");
    if (!code && !error) return false;

    // Always clean the URL so credentials/codes don't linger in history.
    const clean = url.origin + url.pathname;
    history.replaceState(null, "", clean);

    if (error) {
      console.warn("[spotify] auth error:", error);
      return true;
    }
    const expectedState = await this.store.get(KEY.state);
    if (!returnedState || returnedState !== expectedState) {
      console.warn("[spotify] state mismatch — ignoring redirect");
      return true;
    }
    const verifier = await this.store.get(KEY.verifier);
    if (!verifier) {
      console.warn("[spotify] missing PKCE verifier — cannot exchange code");
      return true;
    }

    const body = new URLSearchParams({
      grant_type: "authorization_code",
      code: code!,
      redirect_uri: redirectUri(),
      client_id: SPOTIFY.clientId,
      code_verifier: verifier,
    });
    await this.exchange(body);
    await this.store.remove(KEY.verifier);
    await this.store.remove(KEY.state);
    return true;
  }

  /** Drop all tokens (sign out). */
  async logout(): Promise<void> {
    this.accessTok = this.refreshTok = null;
    this.expiresAt = 0;
    await this.store.remove(KEY.refresh);
    await this.store.remove(KEY.access);
    await this.store.remove(KEY.expires);
  }

  // ---- token plumbing -----------------------------------------------------

  /** Valid access token, refreshing if it has (nearly) expired. */
  private async accessToken(): Promise<string | null> {
    if (this.accessTok && Date.now() < this.expiresAt - 5000) return this.accessTok;
    if (!this.refreshTok) return null;
    const body = new URLSearchParams({
      grant_type: "refresh_token",
      refresh_token: this.refreshTok,
      client_id: SPOTIFY.clientId,
    });
    await this.exchange(body);
    return this.accessTok;
  }

  /** POST to the token endpoint and persist the result. */
  private async exchange(body: URLSearchParams): Promise<void> {
    const res = await fetch(SPOTIFY.tokenUrl, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body,
    });
    if (!res.ok) {
      console.warn("[spotify] token exchange failed:", res.status, await res.text());
      return;
    }
    const json = (await res.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in: number;
    };
    this.accessTok = json.access_token;
    this.expiresAt = Date.now() + json.expires_in * 1000;
    // Spotify only returns a new refresh_token sometimes; keep the old otherwise.
    if (json.refresh_token) this.refreshTok = json.refresh_token;

    await this.store.set(KEY.access, this.accessTok);
    await this.store.set(KEY.expires, String(this.expiresAt));
    if (this.refreshTok) await this.store.set(KEY.refresh, this.refreshTok);
  }

  // ---- Web API ------------------------------------------------------------

  /** Authorized fetch against the Web API; retries once after a 401. */
  private async api(path: string, init: RequestInit = {}, retry = true): Promise<Response> {
    const token = await this.accessToken();
    if (!token) throw new Error("not authenticated");
    const res = await fetch(`${SPOTIFY.apiBase}${path}`, {
      ...init,
      headers: { ...(init.headers ?? {}), Authorization: `Bearer ${token}` },
    });
    if (res.status === 401 && retry) {
      this.expiresAt = 0; // force a refresh
      return this.api(path, init, false);
    }
    return res;
  }

  /** Current track, or null if nothing is loaded / no active device. */
  async nowPlaying(): Promise<NowPlaying | null> {
    const res = await this.api("/me/player/currently-playing");
    if (res.status === 204) return { track: "", artist: "", isPlaying: false, hasDevice: false };
    if (!res.ok) {
      console.warn("[spotify] currently-playing failed:", res.status);
      return null;
    }
    const json = (await res.json()) as {
      is_playing: boolean;
      item: { name: string; artists: { name: string }[] } | null;
    };
    if (!json.item) return { track: "", artist: "", isPlaying: json.is_playing, hasDevice: true };
    return {
      track: json.item.name,
      artist: json.item.artists.map((a) => a.name).join(", "),
      isPlaying: json.is_playing,
      hasDevice: true,
    };
  }

  async play(): Promise<void> {
    await this.api("/me/player/play", { method: "PUT" });
  }
  async pause(): Promise<void> {
    await this.api("/me/player/pause", { method: "PUT" });
  }
  async next(): Promise<void> {
    await this.api("/me/player/next", { method: "POST" });
  }
  async previous(): Promise<void> {
    await this.api("/me/player/previous", { method: "POST" });
  }
}
