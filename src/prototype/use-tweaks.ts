// use-tweaks.js — state hook behind <TweaksPanel>; mirrors edits to the host frame.

import * as React from 'react'

// ── useTweaks ───────────────────────────────────────────────────────────────
// Single source of truth for tweak values. setTweak persists via the host
// (__edit_mode_set_keys → host rewrites the EDITMODE block on disk).
type SetTweak<T> = {
  <K extends keyof T>(key: K, value: T[K]): void
  (edits: Partial<T>): void
}

function useTweaks<T extends object>(defaults: T): [T, SetTweak<T>] {
  const [values, setValues] = React.useState<T>(defaults);
  // Accepts either setTweak('key', value) or setTweak({ key: value, ... }) so a
  // useState-style call doesn't write a "[object Object]" key into the persisted
  // JSON block.
  const setTweak = React.useCallback((keyOrEdits: keyof T | Partial<T>, val?: unknown) => {
    const edits = (typeof keyOrEdits === 'object' && keyOrEdits !== null
      ? keyOrEdits : { [keyOrEdits as PropertyKey]: val }) as Partial<T>;
    setValues((prev) => ({ ...prev, ...edits }));
    window.parent.postMessage({ type: '__edit_mode_set_keys', edits }, '*');
    // Same-window signal so in-page listeners (deck-stage rail thumbnails)
    // can react — the parent message only reaches the host, not peers.
    window.dispatchEvent(new CustomEvent('tweakchange', { detail: edits }));
  }, []) as SetTweak<T>;
  return [values, setTweak];
}

export { useTweaks };
