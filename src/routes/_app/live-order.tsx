import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  RotateCw,
  Lock,
  Globe,
  Monitor,
  ExternalLink,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import type { LiveOrderBounds, LiveOrderViewState } from "@/types/electron";

export const Route = createFileRoute("/_app/live-order")({
  head: () => ({ meta: [{ title: "Live Order · RSP MediBill" }] }),
  component: LiveOrderPage,
});

const LIVE_ORDER_URL = "https://liveorder.in/";

const DEFAULT_STATE: LiveOrderViewState = {
  status: "idle",
  url: LIVE_ORDER_URL,
  title: "Live Order",
  canGoBack: false,
  canGoForward: false,
};

function hasBlockingDomOverlay(): boolean {
  if (typeof document === "undefined") return false;
  return Boolean(
    document.querySelector(
      '[data-radix-popper-content-wrapper], [role="dialog"], [data-slot="sheet-content"], [data-slot="dialog-content"]',
    ),
  );
}

function LiveOrderPage() {
  const navigate = useNavigate();
  const viewportRef = useRef<HTMLDivElement>(null);
  const [platformChecked, setPlatformChecked] = useState(false);
  const [isElectronDesktop, setIsElectronDesktop] = useState(false);
  const [viewState, setViewState] = useState<LiveOrderViewState>(DEFAULT_STATE);
  const [hasLoadedReadyOnce, setHasLoadedReadyOnce] = useState(false);
  const [overlayOpen, setOverlayOpen] = useState(false);

  useEffect(() => {
    setIsElectronDesktop(Boolean(window.electronAPI?.isElectron && window.electronAPI?.liveOrder));
    setPlatformChecked(true);
  }, []);

  const handleOpenExternalTab = () => {
    window.open(LIVE_ORDER_URL, "_blank", "noopener,noreferrer");
  };

  const getReturnPath = () => {
    try {
      const saved = sessionStorage.getItem("rsp_live_order_return_to");
      if (saved && saved !== "/live-order" && saved !== "/login") {
        return saved;
      }
    } catch {}
    return "/";
  };

  const handleBackToApp = () => {
    window.electronAPI?.liveOrder?.hide?.().catch(() => {});
    navigate({ to: getReturnPath() as any });
  };

  const measureViewport = useCallback((): LiveOrderBounds | null => {
    const el = viewportRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 10 || rect.height < 10) return null;
    return {
      x: Math.round(rect.left),
      y: Math.round(rect.top),
      width: Math.round(rect.width),
      height: Math.round(rect.height),
    };
  }, []);

  // Subscribe to Electron WebContentsView state & open/preserve Live Order session
  useEffect(() => {
    const api = window.electronAPI?.liveOrder;
    if (!api) return;

    let active = true;
    const unsubscribe = api.onStateChange((next) => {
      if (!active) return;
      setViewState(next);
      if (next.status === "ready") {
        setHasLoadedReadyOnce(true);
      }
    });

    const initialBounds = measureViewport() || undefined;
    api
      .open(initialBounds)
      .then((initialState) => {
        if (!active || !initialState) return;
        setViewState(initialState);
        if (initialState.status === "ready") {
          setHasLoadedReadyOnce(true);
        }
      })
      .catch(() => {});

    return () => {
      active = false;
      unsubscribe?.();
      api.hide().catch(() => {});
    };
  }, [measureViewport]);

  // Detect any open React menu/popover/dialog overlays so native WebContentsView never covers them
  useEffect(() => {
    if (!isElectronDesktop) return;
    const syncOverlay = () => {
      setOverlayOpen(hasBlockingDomOverlay());
    };
    syncOverlay();
    const observer = new MutationObserver(syncOverlay);
    observer.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-state"],
    });
    return () => observer.disconnect();
  }, [isElectronDesktop]);

  // Keep native WebContentsView bounds aligned with `<main>` content area
  useEffect(() => {
    const api = window.electronAPI?.liveOrder;
    if (!isElectronDesktop || !api) return;

    const shouldHideView =
      overlayOpen ||
      viewState.status === "error" ||
      (!hasLoadedReadyOnce && viewState.status !== "ready");

    if (shouldHideView) {
      api.hide().catch(() => {});
      return;
    }

    const syncBounds = () => {
      const bounds = measureViewport();
      if (bounds) {
        api.setBounds(bounds).catch(() => {});
      } else {
        api.hide().catch(() => {});
      }
    };

    syncBounds();
    const raf = requestAnimationFrame(syncBounds);

    const ro = new ResizeObserver(() => syncBounds());
    if (viewportRef.current) {
      ro.observe(viewportRef.current);
    }
    window.addEventListener("resize", syncBounds);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", syncBounds);
    };
  }, [isElectronDesktop, overlayOpen, viewState.status, hasLoadedReadyOnce, measureViewport]);

  return (
    <div className="flex flex-col h-full w-full min-h-0 bg-[#F4F7FB]">
      {/* Compact In-App Toolbar (always visible inside <main> above the WebContentsView) */}
      <div className="h-11 shrink-0 bg-white border-b border-slate-200 px-3 flex items-center justify-between gap-2 select-none">
        <div className="flex items-center gap-2 min-w-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={handleBackToApp}
            className="h-8 px-2.5 text-xs font-semibold gap-1.5 border-slate-300 text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Back</span>
          </Button>

          {isElectronDesktop && (
            <div className="flex items-center gap-1 border-l border-slate-200 pl-2">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={!viewState.canGoBack}
                onClick={() => window.electronAPI?.liveOrder?.goBack()}
                title="Live Order Back"
                className="h-7 w-7 text-slate-600 cursor-pointer"
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                disabled={!viewState.canGoForward}
                onClick={() => window.electronAPI?.liveOrder?.goForward()}
                title="Live Order Forward"
                className="h-7 w-7 text-slate-600 cursor-pointer"
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                onClick={() => window.electronAPI?.liveOrder?.reload()}
                title="Reload Live Order"
                className="h-7 w-7 text-slate-600 cursor-pointer"
              >
                <RotateCw
                  className={`h-3.5 w-3.5 ${viewState.status === "loading" ? "animate-spin text-blue-600" : ""}`}
                />
              </Button>
            </div>
          )}

          <div className="hidden sm:flex items-center gap-1.5 bg-slate-100 border border-slate-200 rounded-md px-2.5 py-1 text-xs text-slate-600 min-w-0 max-w-md">
            <Lock className="h-3 w-3 text-emerald-600 shrink-0" />
            <span className="truncate font-mono text-[11px]">{viewState.url || "https://liveorder.in/"}</span>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!platformChecked ? (
            <Badge variant="outline" className="text-[11px] gap-1.5 border-slate-200 bg-slate-50 text-slate-600">
              <Loader2 className="h-3 w-3 animate-spin" />
              Checking…
            </Badge>
          ) : isElectronDesktop ? (
            viewState.status === "loading" ? (
              <Badge variant="outline" className="text-[11px] gap-1.5 border-blue-200 bg-blue-50 text-blue-700">
                <Loader2 className="h-3 w-3 animate-spin" />
                Loading…
              </Badge>
            ) : viewState.status === "error" ? (
              <Badge variant="outline" className="text-[11px] border-rose-200 bg-rose-50 text-rose-700">
                Connection Failed
              </Badge>
            ) : (
              <Badge variant="outline" className="text-[11px] border-emerald-200 bg-emerald-50 text-emerald-700">
                Live Order Active
              </Badge>
            )
          ) : (
            <Badge variant="outline" className="text-[11px] border-amber-200 bg-amber-50 text-amber-800">
              Browser Tab Mode
            </Badge>
          )}
        </div>
      </div>

      {/* Main Content Area Host */}
      <div ref={viewportRef} className="flex-1 min-h-0 w-full relative overflow-hidden bg-white">
        {!platformChecked ? (
          <div className="h-full w-full flex items-center justify-center p-6 bg-[#F4F7FB]">
            <div className="flex flex-col items-center gap-3 text-center">
              <div className="h-12 w-12 rounded-xl bg-white border border-slate-200 shadow-xs flex items-center justify-center">
                <Globe className="h-6 w-6 text-blue-600 animate-pulse" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900">Preparing Live Order…</div>
                <div className="text-xs text-slate-500 mt-0.5">Checking runtime environment</div>
              </div>
            </div>
          </div>
        ) : !isElectronDesktop ? (
          <div className="h-full w-full flex items-center justify-center p-4 sm:p-6 bg-[#F4F7FB] overflow-y-auto">
            <div className="max-w-md w-full rounded-xl border border-slate-200 bg-white p-6 text-center shadow-xs space-y-4">
              <div className="mx-auto h-12 w-12 rounded-xl bg-blue-50 border border-blue-100 flex items-center justify-center text-blue-600">
                <Monitor className="h-6 w-6" />
              </div>
              <div className="space-y-2">
                <h2 className="text-base font-bold text-slate-900">
                  Open LiveOrder in Browser Tab
                </h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  <strong>LiveOrder</strong> (<code>https://liveorder.in/</code>) sets{" "}
                  <code>X-Frame-Options: SAMEORIGIN</code>, which prevents Chrome and other browsers from embedding
                  it inside a web page frame.
                </p>
                <p className="text-xs text-slate-500 leading-relaxed">
                  Use <strong>Open LiveOrder</strong> below to launch it in a new browser tab, or use the{" "}
                  <strong>RSP MediBill Desktop App</strong> to run LiveOrder directly inside the app window.
                </p>
              </div>
              <div className="pt-1 flex flex-col-reverse sm:flex-row items-center justify-center gap-2.5">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleBackToApp}
                  className="w-full sm:w-auto h-9 px-4 text-xs font-medium border-slate-300 text-slate-700 hover:bg-slate-100 gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to RSP MediBill
                </Button>
                <Button
                  type="button"
                  onClick={handleOpenExternalTab}
                  className="w-full sm:w-auto h-9 px-4 text-xs font-semibold bg-[#003B6F] hover:bg-[#002B52] text-white gap-1.5 cursor-pointer"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open LiveOrder
                </Button>
              </div>
            </div>
          </div>
        ) : viewState.status === "error" ? (
          <div className="h-full w-full flex items-center justify-center p-6 bg-[#F4F7FB]">
            <div className="max-w-md w-full rounded-xl border border-rose-200 bg-white p-6 text-center shadow-xs space-y-4">
              <div className="mx-auto h-12 w-12 rounded-xl bg-rose-50 border border-rose-100 flex items-center justify-center text-rose-600">
                <AlertTriangle className="h-6 w-6" />
              </div>
              <div className="space-y-1.5">
                <h2 className="text-base font-bold text-slate-900">Unable to Load Live Order</h2>
                <p className="text-xs text-slate-600 leading-relaxed">
                  {viewState.errorDescription || "Could not connect to https://liveorder.in/."}
                  {viewState.errorCode !== undefined && (
                    <span className="block font-mono text-[11px] text-slate-400 mt-1">
                      Error code: {viewState.errorCode}
                    </span>
                  )}
                </p>
              </div>
              <div className="flex items-center justify-center gap-2 pt-1">
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleBackToApp}
                  className="h-9 px-3.5 text-xs font-medium cursor-pointer gap-1.5"
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back
                </Button>
                <Button
                  type="button"
                  onClick={() => window.electronAPI?.liveOrder?.reload()}
                  className="h-9 px-4 text-xs font-semibold bg-emerald-600 hover:bg-emerald-700 text-white gap-1.5 cursor-pointer"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Retry
                </Button>
              </div>
            </div>
          </div>
        ) : !hasLoadedReadyOnce && viewState.status !== "ready" ? (
          <div className="h-full w-full flex items-center justify-center p-6 bg-[#F4F7FB]">
            <div className="flex flex-col items-center gap-3 text-center">
              <div className="h-12 w-12 rounded-xl bg-white border border-slate-200 shadow-xs flex items-center justify-center">
                <Globe className="h-6 w-6 text-blue-600 animate-pulse" />
              </div>
              <div>
                <div className="text-sm font-semibold text-slate-900">Loading Live Order…</div>
                <div className="text-xs text-slate-500 mt-0.5">
                  Connecting securely to https://liveorder.in/
                </div>
              </div>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}
