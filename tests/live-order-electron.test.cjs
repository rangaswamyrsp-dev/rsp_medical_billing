/**
 * RSP MediBill – Live Order Electron WebContentsView & Security Verification
 * Tests:
 *  1. Electron main.cjs uses WebContentsView (persist:liveorder), webSecurity: true,
 *     contextIsolation: true, nodeIntegration: false, sandbox: true, and never strips headers.
 *  2. Unsafe protocols (javascript:, file:) are blocked in will-navigate and setWindowOpenHandler.
 *  3. Preload exposes full window.electronAPI.liveOrder IPC bridge with cleanup unsubscribe.
 *  4. AppTitleBar header Live Order button saves return path & navigates to /live-order.
 *  5. _app.tsx tracks return route and hides WebContentsView when navigating away.
 *  6. /live-order renders ZERO <iframe> tags, provides desktop Back/Forward/Reload + In-App Back,
 *     handles loading & error states, and shows a friendly Desktop-only message in browser mode.
 */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const root = path.resolve(__dirname, "..");

test("LIVE-ORDER 1 – Electron main.cjs security, WebContentsView, and session persistence audit", () => {
  const mainSrc = fs.readFileSync(path.join(root, "electron/main.cjs"), "utf8");

  // 1. Uses Electron WebContentsView with dedicated persistent session partition
  assert.ok(mainSrc.includes("WebContentsView"));
  assert.ok(mainSrc.includes("new WebContentsView("));
  assert.ok(mainSrc.includes("LIVE_ORDER_URL = 'https://liveorder.in/'"));
  assert.ok(mainSrc.includes("LIVE_ORDER_PARTITION = 'persist:liveorder'"));

  // 2. Security best practices enforced (no webSecurity disable, no header stripping bypass)
  assert.ok(mainSrc.includes("contextIsolation: true"));
  assert.ok(mainSrc.includes("nodeIntegration: false"));
  assert.ok(mainSrc.includes("sandbox: true"));
  assert.ok(mainSrc.includes("webSecurity: true"));
  assert.equal(mainSrc.includes("webSecurity: false"), false, "Must NEVER disable webSecurity");
  assert.equal(mainSrc.includes("onHeadersReceived"), false, "Must NEVER strip X-Frame-Options/CSP security headers");

  // 3. Safe URL validation and in-view navigation containment (no external browser tabs)
  assert.ok(mainSrc.includes("isSafeLiveOrderUrl"));
  assert.ok(mainSrc.includes("parsed.protocol === 'https:' || parsed.protocol === 'http:'"));
  assert.ok(mainSrc.includes("wc.on('will-navigate'"));
  assert.ok(mainSrc.includes("wc.setWindowOpenHandler"));

  // 4. Lifecycle and IPC handlers registered
  for (const ch of [
    "live-order-open",
    "live-order-set-bounds",
    "live-order-hide",
    "live-order-go-back",
    "live-order-go-forward",
    "live-order-reload",
    "live-order-get-state",
  ]) {
    assert.ok(mainSrc.includes(`'${ch}'`), `Missing IPC handler: ${ch}`);
  }
  assert.ok(mainSrc.includes("did-fail-load"));
  assert.ok(mainSrc.includes("did-finish-load"));
  assert.ok(mainSrc.includes("destroyLiveOrderView()"));
});

test("LIVE-ORDER 2 – Preload & TypeScript ElectronAPI contract expose liveOrder bridge", () => {
  const preloadSrc = fs.readFileSync(path.join(root, "electron/preload.cjs"), "utf8");
  const dtsSrc = fs.readFileSync(path.join(root, "src/types/electron.d.ts"), "utf8");

  assert.ok(preloadSrc.includes("liveOrder:"));
  for (const method of ["open", "setBounds", "hide", "goBack", "goForward", "reload", "getState", "onStateChange"]) {
    assert.ok(preloadSrc.includes(`${method}:`), `Preload missing liveOrder.${method}`);
    assert.ok(dtsSrc.includes(`${method}:`), `TypeScript ElectronAPI missing liveOrder.${method}`);
  }
  assert.ok(preloadSrc.includes("ipcRenderer.removeListener('live-order-state'"));
});

test("LIVE-ORDER 3 – Header button, layout containment, browser fallback, and zero iframe audit", () => {
  const titleBarSrc = fs.readFileSync(path.join(root, "src/components/app/AppTitleBar.tsx"), "utf8");
  const appLayoutSrc = fs.readFileSync(path.join(root, "src/routes/_app.tsx"), "utf8");
  const liveOrderPageSrc = fs.readFileSync(path.join(root, "src/routes/_app/live-order.tsx"), "utf8");
  const routeTreeSrc = fs.readFileSync(path.join(root, "src/routeTree.gen.ts"), "utf8");

  // Header Live Order button navigates inside app to /live-order
  assert.ok(titleBarSrc.includes('navigate({ to: "/live-order" })'));
  assert.ok(titleBarSrc.includes("handleOpenLiveOrder"));

  // Layout keeps AppTitleBar, AppHeader, AppSidebar visible and hides view when leaving /live-order
  assert.ok(appLayoutSrc.includes("<AppTitleBar />"));
  assert.ok(appLayoutSrc.includes("<AppHeader />"));
  assert.ok(appLayoutSrc.includes("<AppSidebar />"));
  assert.ok(appLayoutSrc.includes('pathname !== "/live-order"'));
  assert.ok(appLayoutSrc.includes("window.electronAPI?.liveOrder?.hide?.()"));

  // LiveOrderPage uses zero <iframe> elements and renders clean Chrome fallback with Open LiveOrder button
  assert.equal(/<iframe\b/i.test(liveOrderPageSrc), false, "Must NEVER render an <iframe> when X-Frame-Options blocks it");
  assert.ok(liveOrderPageSrc.includes("Open LiveOrder in Browser Tab"));
  assert.ok(liveOrderPageSrc.includes("Open LiveOrder"));
  assert.ok(liveOrderPageSrc.includes('"_blank", "noopener,noreferrer"'));
  assert.ok(liveOrderPageSrc.includes("X-Frame-Options: SAMEORIGIN"));
  assert.ok(liveOrderPageSrc.includes("Back to RSP MediBill"));
  assert.ok(liveOrderPageSrc.includes("platformChecked"));
  assert.ok(liveOrderPageSrc.includes("Loading Live Order"));
  assert.ok(liveOrderPageSrc.includes("Unable to Load Live Order"));
  assert.ok(liveOrderPageSrc.includes("window.electronAPI?.liveOrder"));
  assert.ok(liveOrderPageSrc.includes("hasBlockingDomOverlay"));

  // Route is generated in TanStack Router routeTree
  assert.ok(routeTreeSrc.includes("'/_app/live-order'"));
});
