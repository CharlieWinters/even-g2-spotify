/**
 * Browser-preview UI. Invisible on real glasses (the display lives on the
 * glass), but in `npm run dev` it mirrors the exact glass text and stands in for
 * the glasses gestures with on-screen buttons + keys. It also surfaces the
 * Connect button and the exact redirect URI to register in the Spotify
 * dashboard — the whole point of the PoC.
 */
import { redirectUri } from "./config.ts";

export type Gesture = "single" | "double" | "up" | "down";
type Status = "idle" | "live" | "error";

let statusEl: HTMLDivElement;
let glassEl: HTMLPreElement;
let connectBtn: HTMLButtonElement;
let logoutBtn: HTMLButtonElement;
let gestureHandler: ((g: Gesture) => void) | null = null;

export function mountUi(): void {
  const app = document.querySelector<HTMLDivElement>("#app")!;
  app.innerHTML = `
    <main class="panel">
      <header>
        <h1>G2 Spotify Remote</h1>
        <div id="status" class="status status-idle">Starting…</div>
      </header>
      <pre id="glass" class="glass" aria-live="polite"></pre>
      <div class="controls">
        <button data-g="single">Tap (play/pause)</button>
        <button data-g="up">▲ next</button>
        <button data-g="down">▼ previous</button>
        <button data-g="double">Double-tap (exit)</button>
      </div>
      <div class="auth">
        <button id="connect" class="primary">Connect Spotify</button>
        <button id="logout" hidden>Disconnect</button>
      </div>
      <p class="redirect">Register this redirect URI in your Spotify app:<br><code>${redirectUri()}</code></p>
      <footer>Keys: Space = tap · D = double-tap · ↑/↓ = swipe.</footer>
    </main>
  `;
  statusEl = app.querySelector<HTMLDivElement>("#status")!;
  glassEl = app.querySelector<HTMLPreElement>("#glass")!;
  connectBtn = app.querySelector<HTMLButtonElement>("#connect")!;
  logoutBtn = app.querySelector<HTMLButtonElement>("#logout")!;

  app.querySelectorAll<HTMLButtonElement>(".controls button").forEach((btn) => {
    btn.addEventListener("click", () => gestureHandler?.(btn.dataset.g as Gesture));
  });
  window.addEventListener("keydown", (e) => {
    if (e.code === "KeyD") gestureHandler?.("double");
    else if (e.code === "Space") {
      e.preventDefault();
      gestureHandler?.("single");
    } else if (e.code === "ArrowUp") {
      e.preventDefault();
      gestureHandler?.("up");
    } else if (e.code === "ArrowDown") {
      e.preventDefault();
      gestureHandler?.("down");
    }
  });

  // Log the redirect URI prominently — copy it into the dashboard verbatim.
  console.info("[spotify] redirect URI to register:", redirectUri());
  injectStyles();
}

export function setGlass(content: string): void {
  if (glassEl) glassEl.textContent = content;
}
export function setStatus(kind: Status, text: string): void {
  if (!statusEl) return;
  statusEl.className = `status status-${kind}`;
  statusEl.textContent = text;
}
export function onGesture(handler: (g: Gesture) => void): void {
  gestureHandler = handler;
}
export function onConnect(handler: () => void): void {
  connectBtn?.addEventListener("click", handler);
}
export function onLogout(handler: () => void): void {
  logoutBtn?.addEventListener("click", handler);
}
export function showAuthButtons(authed: boolean): void {
  if (connectBtn) connectBtn.hidden = authed;
  if (logoutBtn) logoutBtn.hidden = !authed;
}

function injectStyles(): void {
  const css = `
    :root { color-scheme: dark; }
    html, body { margin: 0; height: 100%; background: #1b1b1b; color: #E5E5E5;
      font: 16px/1.4 -apple-system, BlinkMacSystemFont, 'Helvetica Neue', system-ui, sans-serif;
      touch-action: manipulation; -webkit-text-size-adjust: 100%; overscroll-behavior: none; }
    #app { display: flex; min-height: 100%; }
    .panel { display: flex; flex-direction: column; gap: 14px; width: 100%;
      max-width: 760px; margin: 0 auto; padding: 24px; box-sizing: border-box; }
    header { display: flex; align-items: center; justify-content: space-between; }
    h1 { font-size: 18px; font-weight: 600; margin: 0; letter-spacing: 0.02em; }
    .status { font-size: 12px; padding: 4px 10px; border-radius: 999px; border: 1px solid transparent;
      letter-spacing: 0.04em; text-transform: uppercase; }
    .status-idle  { color: #A7A7A7; border-color: #3E3E3E; }
    .status-live  { color: #1DB954; border-color: #1DB954; background: rgba(29,185,84,0.08); }
    .status-error { color: #FF453A; border-color: #FF453A; background: rgba(255,69,58,0.08); }
    .glass { margin: 0; background: #000; color: #1DB954; border: 1px solid #3E3E3E;
      border-radius: 12px; padding: 18px; font-family: ui-monospace, 'SF Mono', Menlo, Consolas, monospace;
      font-size: 16px; line-height: 1.25; white-space: pre; overflow: auto; aspect-ratio: 576 / 288; }
    .controls { display: flex; gap: 8px; flex-wrap: wrap; }
    .controls button, .auth button { padding: 9px 14px; border-radius: 8px; border: 1px solid #1DB954;
      background: rgba(29,185,84,0.08); color: #1DB954; font-size: 13px; cursor: pointer; }
    .auth { display: flex; gap: 8px; }
    .auth .primary { background: #1DB954; color: #07130b; font-weight: 600; border-color: #1DB954; }
    .redirect { font-size: 12px; color: #A7A7A7; margin: 0; }
    .redirect code { color: #E5E5E5; word-break: break-all; }
    footer { font-size: 12px; color: #7B7B7B; }
  `;
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
}
