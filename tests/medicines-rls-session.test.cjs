// ==============================================================================
// RSP MediBill — Medicine Import RLS & Shop Admin Session Test Suite
//
// Verifies:
//   1. SQL Migration Security Audit (`015_medicines_tenant_rls.sql`):
//      - No `DISABLE ROW LEVEL SECURITY`
//      - No `USING (true)` or `WITH CHECK (true)` policies
//      - No `anon` or `PUBLIC` insert/select policies or grants
//      - Strict `public.is_authorized_tenant_user` helper + Super Admin `public.is_admin()`
//      - Policies for `medicines` and companion import/billing tables
//   2. Source Code Session & Payload Verification:
//      - `sb_shopAdminLogin` verifies `setSession`
//      - `sb_shopAdminChangePassword` & `login.tsx` refresh/sync Supabase Auth session
//      - `sb_bulkInsertMedicines` validates session + enforces `tenant_id` on every row
//      - `logout()` clears Supabase Auth session
//   3. Deterministic In-Memory Policy & Import Simulation:
//      - 1-row insert for T451412 succeeds
//      - 914-row Excel chunked import (200x4 + 114) succeeds with `tenant_id: "T451412"`
//      - Cross-tenant insert (`T451412` -> `T1001`) blocked
//      - Deactivated profile or tenant blocked
//      - Cashier blocked from medicine write while allowed read
//      - Partner user blocked from `medicines`
//      - Super Admin (`is_admin()`) preserved
// ==============================================================================

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const MIGRATION_PATH = path.join(ROOT, "supabase/migrations/portal/015_medicines_tenant_rls.sql");
const SHOP_AUTH_PATH = path.join(ROOT, "src/lib/shop-auth-supabase.ts");
const MEDICINES_SB_PATH = path.join(ROOT, "src/lib/medicines-supabase.ts");
const LOGIN_PATH = path.join(ROOT, "src/routes/login.tsx");
const AUTH_PATH = path.join(ROOT, "src/lib/auth.ts");

// --- In-memory Replica of SQL Helper & Session Guard ---

function isAuthorizedTenantUser({
  authUid,
  jwtAppMetadata,
  profiles,
  tenants,
  targetTenantId,
  allowedRoles = ["Admin", "Manager", "Pharmacist", "Cashier"],
}) {
  if (!authUid) return false;
  const cleanTarget = (targetTenantId || "").trim();
  if (!cleanTarget) return false;

  const profile = profiles.find((p) => p.id === authUid && p.active === true && p.tenant_id === cleanTarget);
  if (!profile) return false;

  const tenant = tenants.find((t) => t.id === profile.tenant_id && t.active === true);
  if (!tenant) return false;

  if (allowedRoles) {
    const roleMatch = allowedRoles.some((r) => r.toLowerCase() === (profile.role || "").toLowerCase());
    if (!roleMatch) return false;
  }

  const jwtTenantId = (jwtAppMetadata?.tenant_id || "").trim();
  if (jwtTenantId && jwtTenantId !== cleanTarget) return false;

  return true;
}

function canPerformMedicineOp({ op, actor, rowTenantId, profiles, tenants, portalAdmins }) {
  if (actor.roleName === "anon") {
    // Migration intentionally does NOT rely on anon for new authenticated flows;
    // authenticated requests use strict policies only.
    return false;
  }
  const isSuperAdmin = portalAdmins.some((a) => a.user_id === actor.uid && a.is_active === true);
  if (isSuperAdmin) return true;

  const allowedRoles =
    op === "SELECT" ? ["Admin", "Manager", "Pharmacist", "Cashier"] : ["Admin", "Manager", "Pharmacist"];

  return isAuthorizedTenantUser({
    authUid: actor.uid,
    jwtAppMetadata: actor.appMetadata,
    profiles,
    tenants,
    targetTenantId: rowTenantId,
    allowedRoles,
  });
}

// --- 1. Migration SQL Security Audit ---

test("SQL Audit: 015_medicines_tenant_rls.sql enforces strict RLS without USING(true) or anon inserts", () => {
  assert.ok(fs.existsSync(MIGRATION_PATH), "Migration 015_medicines_tenant_rls.sql must exist");
  const sql = fs.readFileSync(MIGRATION_PATH, "utf8");
  const executableSql = sql
    .split("\n")
    .filter((line) => !line.trimStart().startsWith("--"))
    .join("\n");
  const normalized = executableSql.replace(/\s+/g, " ");

  assert.equal(/DISABLE ROW LEVEL SECURITY/i.test(executableSql), false, "Must NEVER disable RLS");
  assert.equal(/USING\s*\(\s*true\s*\)/i.test(executableSql), false, "Must NEVER create USING (true) policy");
  assert.equal(/WITH CHECK\s*\(\s*true\s*\)/i.test(executableSql), false, "Must NEVER create WITH CHECK (true) policy");
  assert.equal(/CREATE POLICY[^\n;]*TO\s+anon\b/i.test(executableSql), false, "Must NEVER create TO anon policies");
  assert.equal(/CREATE POLICY[^\n;]*TO\s+PUBLIC\b/i.test(executableSql), false, "Must NEVER create TO PUBLIC policies");
  assert.equal(/GRANT\s+EXECUTE[^\n;]*TO\s+(PUBLIC|anon)\b/i.test(executableSql), false, "Must NEVER grant helper execution to PUBLIC or anon");

  assert.ok(
    /CREATE OR REPLACE FUNCTION public\.is_authorized_tenant_user/i.test(sql),
    "Must define public.is_authorized_tenant_user"
  );
  assert.ok(
    /SECURITY DEFINER\s+SET search_path = public, pg_temp/i.test(normalized),
    "Helper must be SECURITY DEFINER with fixed search_path"
  );
  assert.ok(
    /REVOKE ALL ON FUNCTION public\.is_authorized_tenant_user\(text, text\[\]\) FROM PUBLIC;/i.test(sql) &&
      /REVOKE ALL ON FUNCTION public\.is_authorized_tenant_user\(text, text\[\]\) FROM anon;/i.test(sql) &&
      /GRANT EXECUTE ON FUNCTION public\.is_authorized_tenant_user\(text, text\[\]\) TO authenticated, service_role;/i.test(sql),
    "Helper function privileges must be locked to authenticated & service_role"
  );

  // Medicines policies present
  for (const policyName of [
    "medicines_superadmin_all",
    "medicines_tenant_select",
    "medicines_tenant_insert",
    "medicines_tenant_update",
    "medicines_tenant_delete",
  ]) {
    assert.ok(sql.includes(`"${policyName}"`), `Missing policy ${policyName} on public.medicines`);
  }

  // Companion tables covered
  for (const tbl of [
    "suppliers",
    "purchases",
    "purchase_items",
    "customers",
    "sales",
    "sale_items",
    "sales_returns",
    "sales_return_items",
    "finance_entries",
    "loans",
    "loan_transactions",
    "tenants",
  ]) {
    assert.ok(sql.includes(tbl), `Companion table ${tbl} must be covered in migration`);
  }
});

// --- 2. Source Code Session & Tenant Integrity Audit ---

test("Source Audit: Login, password change, logout, and medicine import maintain valid Supabase Auth session", () => {
  const shopAuth = fs.readFileSync(SHOP_AUTH_PATH, "utf8");
  const medicinesSb = fs.readFileSync(MEDICINES_SB_PATH, "utf8");
  const loginTsx = fs.readFileSync(LOGIN_PATH, "utf8");
  const authTs = fs.readFileSync(AUTH_PATH, "utf8");

  // 1. sb_shopAdminLogin checks setSession error
  assert.ok(
    shopAuth.includes("const { error: setSessionErr } = await supabase.auth.setSession"),
    "sb_shopAdminLogin must verify setSession outcome"
  );

  // 2. sb_shopAdminChangePassword refreshes/syncs Supabase session
  assert.ok(
    shopAuth.includes("await supabase.auth.refreshSession()") &&
      shopAuth.includes("sb_shopAdminLogin(cleanPhone, newPassword)"),
    "sb_shopAdminChangePassword must refresh and fallback re-sync session"
  );

  // 3. ensureShopSupabaseSession exists & checks expiry + tenant mismatch
  assert.ok(
    shopAuth.includes("export async function ensureShopSupabaseSession") &&
      shopAuth.includes("Tenant session mismatch") &&
      shopAuth.includes("Shop Admin authentication session expired"),
    "ensureShopSupabaseSession must validate active/refreshed JWT and tenant match"
  );

  // 4. login.tsx records authUid and passes synced session after password change
  assert.ok(loginTsx.includes("authUid: user.id || undefined"), "completeShopAdminSession must store authUid");
  assert.ok(loginTsx.includes("const syncedSession = res.session"), "login.tsx must use synced session after password change");

  // 5. medicines-supabase.ts validates session & enforces tenant_id
  assert.ok(
    medicinesSb.includes("await ensureShopSupabaseSession(cleanTenantId)") &&
      medicinesSb.includes("tenant_id: cleanTenantId"),
    "medicines-supabase must call ensureShopSupabaseSession and force tenant_id on rows"
  );

  // 6. logout clears Supabase Auth session
  assert.ok(authTs.includes("supabase.auth.signOut()"), "logout() must clear Supabase Auth session");
});

// --- 3. Deterministic RLS Policy & 914-Row Chunked Import Simulation ---

test("Simulation: Authorized Shop Admin T451412 can insert 1 row and 914 chunked rows; cross-tenant/unauthorized denied", () => {
  const tenants = [
    { id: "T451412", name: "Mahaveer", active: true },
    { id: "T1001", name: "ANAM Medical Store", active: true },
    { id: "T9999", name: "Suspended Shop", active: false },
  ];
  const profiles = [
    { id: "e135e17d-1a21-4117-9547-ba7ab35a21ab", tenant_id: "T451412", role: "Admin", active: true },
    { id: "cashier-451412", tenant_id: "T451412", role: "Cashier", active: true },
    { id: "inactive-451412", tenant_id: "T451412", role: "Admin", active: false },
    { id: "suspended-admin", tenant_id: "T9999", role: "Admin", active: true },
  ];
  const portalAdmins = [{ user_id: "superadmin-uid-1", is_active: true }];

  const shopAdminActor = {
    roleName: "authenticated",
    uid: "e135e17d-1a21-4117-9547-ba7ab35a21ab",
    appMetadata: { tenant_id: "T451412", role: "Admin", user_type: "shop_admin" },
  };

  // Single row test
  assert.equal(
    canPerformMedicineOp({ op: "INSERT", actor: shopAdminActor, rowTenantId: "T451412", profiles, tenants, portalAdmins }),
    true
  );

  // 914-row chunked import (200, 200, 200, 200, 114)
  const totalRows = 914;
  const rows = Array.from({ length: totalRows }, (_, i) => ({
    id: `M-${i + 1}`,
    tenant_id: "T451412",
    name: `Medicine ${i + 1}`,
    batch: `B${i + 1}`,
    expiry: "12/2027",
  }));

  let inserted = 0;
  for (let i = 0; i < rows.length; i += 200) {
    const chunk = rows.slice(i, i + 200);
    for (const row of chunk) {
      const ok = canPerformMedicineOp({
        op: "INSERT",
        actor: shopAdminActor,
        rowTenantId: row.tenant_id,
        profiles,
        tenants,
        portalAdmins,
      });
      assert.equal(ok, true, `Row ${row.id} should pass RLS for T451412`);
      inserted++;
    }
  }
  assert.equal(inserted, 914);

  // Cross-tenant insert blocked
  assert.equal(
    canPerformMedicineOp({ op: "INSERT", actor: shopAdminActor, rowTenantId: "T1001", profiles, tenants, portalAdmins }),
    false,
    "Cross-tenant insert into T1001 must be denied"
  );
  assert.equal(
    canPerformMedicineOp({ op: "SELECT", actor: shopAdminActor, rowTenantId: "T1001", profiles, tenants, portalAdmins }),
    false,
    "Cross-tenant select on T1001 must be denied"
  );

  // Deactivated tenant or profile blocked
  assert.equal(
    canPerformMedicineOp({
      op: "INSERT",
      actor: { roleName: "authenticated", uid: "inactive-451412", appMetadata: { tenant_id: "T451412" } },
      rowTenantId: "T451412",
      profiles,
      tenants,
      portalAdmins,
    }),
    false
  );
  assert.equal(
    canPerformMedicineOp({
      op: "INSERT",
      actor: { roleName: "authenticated", uid: "suspended-admin", appMetadata: { tenant_id: "T9999" } },
      rowTenantId: "T9999",
      profiles,
      tenants,
      portalAdmins,
    }),
    false
  );

  // Cashier can read but cannot write medicines
  const cashierActor = {
    roleName: "authenticated",
    uid: "cashier-451412",
    appMetadata: { tenant_id: "T451412", role: "Cashier" },
  };
  assert.equal(
    canPerformMedicineOp({ op: "SELECT", actor: cashierActor, rowTenantId: "T451412", profiles, tenants, portalAdmins }),
    true
  );
  assert.equal(
    canPerformMedicineOp({ op: "INSERT", actor: cashierActor, rowTenantId: "T451412", profiles, tenants, portalAdmins }),
    false
  );

  // Partner user (no profile, not portal admin) blocked
  assert.equal(
    canPerformMedicineOp({
      op: "INSERT",
      actor: { roleName: "authenticated", uid: "partner-uid-1", appMetadata: { role: "partner" } },
      rowTenantId: "T451412",
      profiles,
      tenants,
      portalAdmins,
    }),
    false
  );

  // Super Admin preserved across all tenants
  const superAdminActor = { roleName: "authenticated", uid: "superadmin-uid-1", appMetadata: {} };
  assert.equal(
    canPerformMedicineOp({ op: "INSERT", actor: superAdminActor, rowTenantId: "T451412", profiles, tenants, portalAdmins }),
    true
  );
  assert.equal(
    canPerformMedicineOp({ op: "SELECT", actor: superAdminActor, rowTenantId: "T1001", profiles, tenants, portalAdmins }),
    true
  );
});
