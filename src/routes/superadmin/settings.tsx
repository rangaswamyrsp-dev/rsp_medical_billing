import { createFileRoute } from "@tanstack/react-router";
import { useSuperAdminData } from "@/components/admin/SuperAdminPortalLayout";
import { SettingsAndTermsTab } from "@/components/admin/SettingsAndTermsTab";

export const Route = createFileRoute("/superadmin/settings")({
  head: () => ({
    meta: [
      { title: "Settings & Terms · Super Admin · RSP MediBill" },
      { name: "description", content: "Portal configuration, referral program parameters, and terms of service." },
    ],
  }),
  component: SettingsPage,
});

function SettingsPage() {
  const { settings, terms, loadAllData } = useSuperAdminData();

  if (!settings) {
    return (
      <div className="py-12 text-center text-xs text-slate-500">
        Loading system settings...
      </div>
    );
  }

  return (
    <SettingsAndTermsTab
      settings={settings}
      terms={terms}
      onRefresh={loadAllData}
    />
  );
}
