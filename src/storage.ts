/**
 * Tiny key/value string store, abstracting the Even Hub companion storage
 * (`setLocalStorage`/`getLocalStorage`) from browser `localStorage` so the same
 * token-persistence code runs on glasses and in the dev preview.
 *
 * Tokens are persisted so a one-time auth (done in the phone browser / preview)
 * survives into the glasses session without re-authenticating on the glass.
 */
import type { EvenAppBridge } from "@evenrealities/even_hub_sdk";

export interface KeyValueStore {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
  remove(key: string): Promise<void>;
}

export function bridgeStore(bridge: EvenAppBridge): KeyValueStore {
  return {
    async get(key) {
      const v = await bridge.getLocalStorage(key);
      return v === "" ? null : v;
    },
    async set(key, value) {
      await bridge.setLocalStorage(key, value);
    },
    async remove(key) {
      await bridge.setLocalStorage(key, "");
    },
  };
}

export function browserStore(): KeyValueStore {
  return {
    async get(key) {
      return localStorage.getItem(key);
    },
    async set(key, value) {
      localStorage.setItem(key, value);
    },
    async remove(key) {
      localStorage.removeItem(key);
    },
  };
}
