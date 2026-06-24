/**
 * Even G2 Spotify remote — entry point (proof of concept).
 *
 * Purpose: validate that the OAuth PKCE flow survives the Even Hub WebView and
 * that the Spotify Web API is reachable, then render a glanceable now-playing
 * readout with thumb controls.
 *
 * Gestures (same mapping on glasses + browser preview):
 *   tap          → play / pause
 *   swipe up     → next track
 *   swipe down   → previous track
 *   double-tap   → exit app
 *
 * Auth: linking Spotify requires a redirect, which realistically happens in the
 * phone browser / dev preview. The refresh token is persisted via the SDK's
 * local storage, so the glasses session picks it up without re-authenticating.
 */
import {
  waitForEvenAppBridge,
  CreateStartUpPageContainer,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  OsEventTypeList,
} from "@evenrealities/even_hub_sdk";
import type { EvenAppBridge, EvenHubEvent, LaunchSource } from "@evenrealities/even_hub_sdk";

import { CONFIG } from "./config.ts";
import { SpotifyClient, type NowPlaying } from "./spotify.ts";
import { render, type View } from "./display.ts";
import { bridgeStore, browserStore, type KeyValueStore } from "./storage.ts";
import {
  mountUi,
  setGlass,
  setStatus,
  onGesture,
  onConnect,
  onLogout,
  showAuthButtons,
  type Gesture,
} from "./ui.ts";

const CONTAINER = { id: 1, name: "spotify" } as const;

const nativeAvailable = (): boolean =>
  typeof (window as any).flutter_inappwebview?.callHandler === "function";

mountUi();

async function getBridge(): Promise<EvenAppBridge | null> {
  try {
    return await Promise.race([
      waitForEvenAppBridge(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 1500)),
    ]);
  } catch {
    return null;
  }
}

const bridge = await getBridge();
const native = nativeAvailable() && bridge !== null;
const store: KeyValueStore = native && bridge ? bridgeStore(bridge) : browserStore();

const spotify = new SpotifyClient(store);
await spotify.init();
await spotify.handleRedirect(); // consume ?code= if we just came back from auth

// ---- view state -----------------------------------------------------------

let lastNow: NowPlaying | null = null;
let errorMsg: string | null = null;

function currentView(): View {
  if (errorMsg) return { phase: "error", message: errorMsg };
  if (!spotify.isAuthed) return { phase: "needs-auth", onGlasses: native };
  if (!lastNow) return { phase: "connecting" };
  if (!lastNow.hasDevice) return { phase: "no-device" };
  return { phase: "playing", now: lastNow };
}

setGlass(render(currentView()));
showAuthButtons(spotify.isAuthed);

// ---- gestures (shared by glasses events + browser UI) ---------------------

async function handleGesture(g: Gesture): Promise<void> {
  if (g === "double") {
    requestExit();
    return;
  }
  if (!spotify.isAuthed) {
    // The only useful action when unlinked is to start the auth redirect, and
    // that only works in a browser/WebView with a registered redirect URI.
    if (g === "single" && !native) void spotify.beginAuth();
    return;
  }
  try {
    if (g === "single") {
      if (lastNow?.isPlaying) await spotify.pause();
      else await spotify.play();
    } else if (g === "up") {
      await spotify.next();
    } else if (g === "down") {
      await spotify.previous();
    }
    await poll(); // reflect the new state promptly
  } catch (err) {
    errorMsg = (err as Error)?.message ?? String(err);
  }
}
onGesture((g) => void handleGesture(g));
onConnect(() => {
  spotify.beginAuth().catch((err) => {
    errorMsg = (err as Error)?.message ?? String(err);
    console.error("[spotify] beginAuth failed:", err);
    setStatus("error", errorMsg);
    setGlass(render(currentView()));
  });
});
onLogout(() => {
  void spotify.logout().then(() => {
    lastNow = null;
    showAuthButtons(false);
  });
});

function requestExit(): void {
  if (native && bridge) {
    try {
      void bridge.shutDownPageContainer(1); // system exit confirmation dialog
    } catch (err) {
      console.warn("[spotify] shutDownPageContainer failed:", err);
    }
  } else {
    setStatus("idle", "Exit requested (preview only)");
  }
}

// ---- polling now-playing --------------------------------------------------

async function poll(): Promise<void> {
  if (!spotify.isAuthed) return;
  try {
    lastNow = await spotify.nowPlaying();
    errorMsg = null;
    setStatus("live", lastNow?.hasDevice ? "Connected" : "Connected · no active device");
  } catch (err) {
    errorMsg = (err as Error)?.message ?? String(err);
    setStatus("error", errorMsg);
  }
}

// ---- render loop (throttled, mirrors glass + browser) ---------------------

let lastSent = "";
let writing = false;
function startLoops(): void {
  void poll();
  setInterval(() => void poll(), CONFIG.pollIntervalMs);

  setInterval(async () => {
    const content = render(currentView());
    setGlass(content); // browser mirror, instant
    if (!native || !bridge || writing || content === lastSent) return;
    writing = true;
    lastSent = content;
    try {
      await bridge.textContainerUpgrade(
        new TextContainerUpgrade({ containerID: CONTAINER.id, containerName: CONTAINER.name, content }),
      );
    } catch (err) {
      console.warn("[spotify] glass write failed:", err);
    } finally {
      writing = false;
    }
  }, CONFIG.displayIntervalMs);
}

// ---- glasses event routing ------------------------------------------------

/**
 * Map a glasses event to a gesture. On a text container with `isEventCapture`,
 * only swipes arrive as `textEvent`; single/double presses arrive as `sysEvent`.
 * Protobuf omits zero-valued fields and CLICK === 0, so a single tap arrives as
 * a `sysEvent` with eventType undefined — coalesce to CLICK. Lifecycle/exit
 * sysEvents are non-zero and fall through to null (handled by the caller).
 */
function readGesture(event: EvenHubEvent): Gesture | null {
  if (event.textEvent) {
    const type = event.textEvent.eventType ?? OsEventTypeList.CLICK_EVENT;
    if (type === OsEventTypeList.SCROLL_TOP_EVENT) return "up";
    if (type === OsEventTypeList.SCROLL_BOTTOM_EVENT) return "down";
    return null;
  }
  if (event.sysEvent) {
    const type = event.sysEvent.eventType ?? OsEventTypeList.CLICK_EVENT;
    if (type === OsEventTypeList.DOUBLE_CLICK_EVENT) return "double";
    if (type === OsEventTypeList.CLICK_EVENT) return "single";
  }
  return null;
}

// ---- cleanup --------------------------------------------------------------

let unsubscribe: (() => void) | null = null;
let unsubLaunch: (() => void) | null = null;
let cleaned = false;
function cleanup(): void {
  if (cleaned) return;
  cleaned = true;
  unsubscribe?.();
  unsubLaunch?.();
}
window.addEventListener("beforeunload", cleanup);

// ---- glasses path ---------------------------------------------------------

async function runOnGlasses(b: EvenAppBridge): Promise<void> {
  // Register launch-source early — it fires exactly once. Tells us whether the
  // app was opened from the phone app menu or the on-glasses touchpad menu.
  unsubLaunch = b.onLaunchSource((source: LaunchSource) => {
    const where = source === "glassesMenu" ? "glasses menu" : "phone app menu";
    console.info("[spotify] launched from:", source);
    setStatus("live", `Launched from ${where}`);
  });

  const container = new TextContainerProperty({
    xPosition: 0,
    yPosition: 0,
    width: 576,
    height: 288,
    borderWidth: 0,
    borderColor: 0,
    paddingLength: 6,
    containerID: CONTAINER.id,
    containerName: CONTAINER.name,
    content: render(currentView()),
    isEventCapture: 1,
  });
  // createStartUpPageContainer is one-shot: if a page already exists (the widget
  // survived a previous QR scan, or we reloaded after the OAuth redirect), a
  // second call returns `invalid` (1). In that case redraw with rebuildPageContainer,
  // which takes the same container config. Trying create first keeps a truly
  // first launch on the documented happy path.
  const created = await b.createStartUpPageContainer(
    new CreateStartUpPageContainer({ containerTotalNum: 1, textObject: [container] }),
  );
  let ready = created === 0;
  if (!ready) {
    console.warn(`[spotify] createStartUpPageContainer returned ${created}; falling back to rebuildPageContainer`);
    ready = await b.rebuildPageContainer(
      new RebuildPageContainer({ containerTotalNum: 1, textObject: [container] }),
    );
  }
  if (!ready) {
    setStatus("error", `page setup failed (create=${created})`);
    console.error("[spotify] page setup failed; create result:", created);
    return;
  }

  unsubscribe = b.onEvenHubEvent((event: EvenHubEvent) => {
    if (
      event.sysEvent?.eventType === OsEventTypeList.SYSTEM_EXIT_EVENT ||
      event.sysEvent?.eventType === OsEventTypeList.ABNORMAL_EXIT_EVENT
    ) {
      cleanup();
      return;
    }
    const g = readGesture(event);
    if (g) void handleGesture(g);
  });

  startLoops();
}

// ---- boot -----------------------------------------------------------------

if (native && bridge) {
  await runOnGlasses(bridge);
} else {
  setStatus("idle", spotify.isAuthed ? "Preview mode" : "Preview mode — press Connect");
  startLoops();
}
