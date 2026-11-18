import { createFileRoute, Outlet, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { AppSidebar } from "@/components/app/AppSidebar";
import { AppHeader } from "@/components/app/AppHeader";
import { AppTitleBar } from "@/components/app/AppTitleBar";
import { ChatHelpFab } from "@/components/app/ChatHelpFab";
import { getUser, getOrRestoreSession } from "@/lib/auth";
import { useFeatures, setActiveTenant } from "@/lib/tenant";
import { reloadStore } from "@/lib/store";

export const Route = createFileRoute("/_app")({
  beforeLoad: async () => {
    if (typeof window !== "undefined") {
      const user = await getOrRestoreSession();
      if (!user) {
        throw redirect({ to: "/login" });
      }
    }
  },
  component: AppLayout,
});

function AppLayout() {
  const features = useFeatures();
  const navigate = useNavigate();
  const [authChecked, setAuthChecked] = useState(false);
  const [isAuthenticated, setIsAuthenticated] = useState(false);

  useEffect(() => {
    let active = true;
    async function verify() {
      const user = await getOrRestoreSession();
      if (!active) return;
      if (!user) {
        setIsAuthenticated(false);
        setAuthChecked(true);
        navigate({ to: "/login", replace: true });
        return;
      }

      // Restore shop/tenant session data
      if (user.tenantId) {
        setActiveTenant(user.tenantId);
        reloadStore();
      }
      setIsAuthenticated(true);
      setAuthChecked(true);
    }
    verify();
    return () => {
      active = false;
    };
  }, [navigate]);

  useEffect(() => {
    const handleGlobalShortcuts = (e: KeyboardEvent) => {
      // Toggle sidebar collapse: Ctrl + B
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("rsp:toggle-sidebar"));
        return;
      }

      // Help Assistant: F1
      if (e.key === "F1") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("rsp:open-chat"));
        return;
      }

      // New Bill / Billing Navigation: F2
      if (e.key === "F2") {
        e.preventDefault();
        navigate({ to: "/" });
        window.dispatchEvent(new CustomEvent("rsp:shortcut-f2"));
        return;
      }

      // Focus Search: F3
      if (e.key === "F3") {
        e.preventDefault();
        const medSearch = document.getElementById("medicine-search-input") as HTMLInputElement | null;
        if (medSearch) {
          medSearch.focus();
          medSearch.select();
        } else {
          navigate({ to: "/" });
          setTimeout(() => {
            const el = document.getElementById("medicine-search-input") as HTMLInputElement | null;
            if (el) {
              el.focus();
              el.select();
            }
          }, 80);
        }
        return;
      }

      // Inventory: F7
      if (e.key === "F7") {
        e.preventDefault();
        navigate({ to: "/inventory" });
        return;
      }

      // Purchase: F8
      if (e.key === "F8") {
        e.preventDefault();
        navigate({ to: "/purchase" });
        return;
      }
    };

    window.addEventListener("keydown", handleGlobalShortcuts);
    return () => window.removeEventListener("keydown", handleGlobalShortcuts);
  }, [navigate]);

  // Loading splash while checking auth — prevents any flash of protected data
  if (!authChecked || !isAuthenticated) {
    return (
      <div className="flex h-screen w-full flex-col bg-[#0A2540] text-white">
        <AppTitleBar />
        <div className="flex flex-1 items-center justify-center p-6">
          <div className="flex flex-col items-center gap-4 text-center">
            <div className="h-16 w-16 overflow-hidden rounded-2xl bg-white p-2 shadow-2xl ring-4 ring-emerald-500/20">
              <img
                src="/rspmedibill-logo.jpeg"
                alt="RSP MediBill"
                className="h-full w-full object-contain animate-pulse"
              />
            </div>
            <div>
              <div className="text-lg font-bold text-white tracking-tight">RSP MediBill</div>
              <div className="text-xs text-slate-300 mt-1">Verifying authorized session...</div>
            </div>
            <div className="h-1 w-44 overflow-hidden rounded-full bg-slate-800">
              <div className="h-full w-full bg-[#10B981] animate-pulse" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex h-screen w-full flex-col overflow-hidden bg-[#F4F7FB] text-slate-800">
      {/* 1. Custom Dark Blue Windows Title Bar */}
      <AppTitleBar />

      {/* 2. Top Header (Full Width under Title Bar) */}
      <AppHeader />

      {/* 3. Main Workspace: Sidebar on Left, Content on Right */}
      <div className="flex flex-1 min-h-0 w-full overflow-hidden">
        <AppSidebar />
        <main className="flex-1 overflow-auto min-w-0 bg-[#F4F7FB]">
          <Outlet />
        </main>
      </div>

      {features.helpAssistant && <ChatHelpFab />}
    </div>
  );
}
