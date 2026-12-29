/**
 * happy-dom's window as the globals, set before React loads: react-dom decides at import whether
 * it runs in a browser. IndexedDB (the web app's secrets and database) is fake-indexeddb, in memory.
 * Imported first by tests/dom.ts.
 */
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import "fake-indexeddb/auto";

// Scripts a component adds (Vercel analytics) are not fetched, and count as loaded.
GlobalRegistrator.register({
  url: "http://localhost/",
  width: 1280,
  height: 900,
  settings: { disableJavaScriptFileLoading: true, handleDisabledFileLoadingAsSuccess: true },
});
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

// Screen tests never reach the network: a screen that fetches gets an error, as when offline.
globalThis.fetch = (() => Promise.reject(new TypeError("no network in tests"))) as typeof fetch;
