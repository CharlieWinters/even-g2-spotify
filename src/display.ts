/**
 * Composes the text for the single full-canvas (576×288) text container.
 * One string with `\n` breaks, pushed via `textContainerUpgrade`. Firmware font
 * is fixed, so layout is purely line-based.
 */
import type { NowPlaying } from "./spotify.ts";

// Header glyph is a plain bullet — exotic glyphs like ♫ are outside the
// firmware font and make createStartUpPageContainer reject the page (result 1).
const HEADER = "● SPOTIFY   (tap: play/pause · 2x: exit)";
const HINT = "swipe ▲ next · ▼ previous";

/** Clip a line so it doesn't overflow the glass width (~36 mono chars). */
function clip(s: string, max = 34): string {
  return s.length > max ? s.slice(0, max - 1) + "…" : s;
}

export type View =
  | { phase: "connecting" }
  | { phase: "needs-auth"; onGlasses: boolean }
  | { phase: "no-device" }
  | { phase: "playing"; now: NowPlaying }
  | { phase: "error"; message: string };

export function render(view: View): string {
  switch (view.phase) {
    case "connecting":
      return [HEADER, "", "Connecting…"].join("\n");

    case "needs-auth":
      return view.onGlasses
        ? [HEADER, "", "Not linked.", "Open this app on your phone", "to connect Spotify."].join("\n")
        : [HEADER, "", "Not linked.", "Press Connect to link Spotify."].join("\n");

    case "no-device":
      return [HEADER, "", "No active device.", "Start playing on your phone,", "then it'll show here."].join("\n");

    case "playing": {
      const { now } = view;
      if (!now.track) return [HEADER, "", "Nothing playing.", HINT].join("\n");
      const state = now.isPlaying ? "> Playing" : "|| Paused";
      return [HEADER, "", clip(now.track), clip(now.artist), "", `${state}   ·   ${HINT}`].join("\n");
    }

    case "error":
      return [HEADER, "", "Error:", clip(view.message)].join("\n");
  }
}
