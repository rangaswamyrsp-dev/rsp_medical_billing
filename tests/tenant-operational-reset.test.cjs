/**
 * RSP MediBill – Atomic Tenant Operational Data Reset Tests
 */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadTsModule(relPath, customRequire = {}) {
  const fullPath = path.resolve(__dirname, "..", relPath);
  const src = fs.readFileSync(fullPath, "utf8").replace(/\bimport\.meta\.env\b/g, "({ VITE_GOOGLE_CLIENT_ID: '' })");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const mod = { exports: {} };
  const fn = new Function(
    "exports",
    "require",
    "module",
    "__filename",
    "__dirname",
    transpiled.outputText
  );
  fn(
    mod.exports,
    (id) => {
      if (customRequire[id]) return customRequire[id];
      return require(id);
    },
    mod,
    fullPath,
    path.dirname(fullPath)
  );
  return mod.exports;
}

const rpcInvocations = [];
let mockRpcMode = "success";

const backupMod = loadTsModule("src/lib/gdrive-backup.ts", {
  "@/lib/supabase": {
    supabase: {
      rpc: async (fnName, params) => {
        rpcInvocations.push({ fnName, params });
        if (mockRpcMode === "schema_missing") {
          return {
            data: null,
            error: {
              code: "PGRST202",
              message:
                "Could not find the function public.fn_reset_tenant_operational_data(p_confirmation, p_tenant_id) in the schema cache",
            },
          };
        }
        if (mockRpcMode === "unauthorized") {
          return {
            data: {
              success: false,
              error: "Unauthorized: Only an active Shop Admin of this store may reset operational data.",
            },
            error: null,
          };
        }
        return {
          data: {
            success: true,
            tenant_id: params.p_tenant_id,
            total_deleted: 42,
            deleted_counts: { medicines: 10, sales: 12, customers: 8, purchases: 12 },
            storage_settings_restored: true,
            storage_rules_reseeded: 6,
            shop_data_settings_restored: true,
            reset_at: "2026-11-26T12:30:00Z",
          },
          error: null,
        };
      },
    },
  },
});

test("TEST 1 – executeTenantDatabaseReset validates tenant_id and DELETE confirmation before RPC", async () => {
  rpcInvocations.length = 0;

  const rEmpty = await backupMod.executeTenantDatabaseReset("", "DELETE");
  assert.match(rEmpty.error || "", /verified shop identity/i);
  assert.equal(rpcInvocations.length, 0);

  const rFallback = await backupMod.executeTenantDatabaseReset("T001", "DELETE");
  assert.match(rFallback.error || "", /fallback ID/i);
  assert.equal(rpcInvocations.length, 0);

  const rBadConf = await backupMod.executeTenantDatabaseReset("T721964", "delete");
  assert.match(rBadConf.error || "", /"DELETE"/);
  assert.equal(rpcInvocations.length, 0);
});

test("TEST 2 – executeTenantDatabaseReset handles PGRST202 schema cache error, auth rejection, and success response", async () => {
  rpcInvocations.length = 0;

  mockRpcMode = "schema_missing";
  const rMissing = await backupMod.executeTenantDatabaseReset("T_TEST_1", "DELETE");
  assert.match(rMissing.error || "", /032_atomic_tenant_operational_data_reset/);

  mockRpcMode = "unauthorized";
  const rUnauth = await backupMod.executeTenantDatabaseReset("T_TEST_1", "DELETE");
  assert.match(rUnauth.error || "", /Unauthorized/i);

  mockRpcMode = "success";
  const rOk = await backupMod.executeTenantDatabaseReset("T_TEST_1", "DELETE");
  assert.equal(rOk.error, null);
  assert.equal(rOk.result.success, true);
  assert.equal(rOk.result.tenant_id, "T_TEST_1");
  assert.equal(rOk.result.total_deleted, 42);
  assert.equal(rpcInvocations[rpcInvocations.length - 1].fnName, "fn_reset_tenant_operational_data");
  assert.deepEqual(rpcInvocations[rpcInvocations.length - 1].params, {
    p_tenant_id: "T_TEST_1",
    p_confirmation: "DELETE",
  });
});

test("TEST 3 – Migration 032 SQL Audit: signature, schema cache reload, auth, FK child-first order & preserved tables", () => {
  const sql = fs.readFileSync(
    path.resolve(__dirname, "..", "supabase/migrations/portal/032_atomic_tenant_operational_data_reset.sql"),
    "utf8"
  );

  // Exact RPC signature & PostgREST cache reload
  assert.ok(sql.includes("CREATE OR REPLACE FUNCTION public.fn_reset_tenant_operational_data("));
  assert.ok(sql.includes("p_tenant_id TEXT"));
  assert.ok(sql.includes("p_confirmation TEXT"));
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"));
  assert.ok(sql.includes("REVOKE ALL ON FUNCTION public.fn_reset_tenant_operational_data(TEXT, TEXT) FROM PUBLIC, anon;"));
  assert.ok(sql.includes("GRANT EXECUTE ON FUNCTION public.fn_reset_tenant_operational_data(TEXT, TEXT) TO authenticated, service_role;"));

  // Server-side authorization & confirmation & concurrency lock
  assert.ok(sql.includes("v_conf <> 'DELETE'"));
  assert.ok(sql.includes("is_authorized_tenant_user(v_tenant, ARRAY['Admin'])"));
  assert.ok(sql.includes("public.is_admin()"));
  assert.ok(sql.includes("request.jwt.claims"));
  assert.ok(sql.includes("v_jwt_tenant IS NOT NULL AND v_jwt_tenant <> v_tenant"));
  assert.ok(sql.includes("pg_advisory_xact_lock"));
  assert.ok(sql.includes("WHERE tenant_id = $1"));

  // CRITICAL SECURITY INVARIANT: Never inspect `current_user` in executable SQL inside SECURITY DEFINER!
  const executableSql = sql
    .replace(/--.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(/\bcurrent_user\b/i.test(executableSql), false);

  // Must NEVER disable FKs, truncate, or touch global catalogue / tenants / profiles / gst_profiles
  assert.equal(/DISABLE\s+TRIGGER/i.test(sql), false);
  assert.equal(/\bTRUNCATE\b/i.test(sql), false);
  assert.equal(/DELETE\s+FROM\s+public\.medicine_catalogue\b/i.test(sql), false);
  assert.equal(/DELETE\s+FROM\s+public\.tenants\b/i.test(sql), false);
  assert.equal(/DELETE\s+FROM\s+public\.profiles\b/i.test(sql), false);
  assert.equal(/DELETE\s+FROM\s+public\.gst_profiles\b/i.test(sql), false);

  // Strict child-first deletion order
  const idxBarcodes = sql.indexOf("'medicine_barcodes'");
  const idxMedicines = sql.indexOf("'medicines'");
  const idxMasters = sql.indexOf("'tenant_medicine_masters'");
  const idxSeq = sql.indexOf("'tenant_sequences'");
  assert.ok(idxBarcodes > 0 && idxMedicines > idxBarcodes && idxMasters > idxMedicines && idxSeq > idxMasters);

  const idxSaleItems = sql.indexOf("'sale_items'");
  const idxSales = sql.indexOf("'sales'");
  const idxCustomers = sql.indexOf("'customers'");
  assert.ok(idxSaleItems > 0 && idxSales > idxSaleItems && idxCustomers > idxSales);

  const idxPurItems = sql.indexOf("'purchase_items'");
  const idxPurchases = sql.indexOf("'purchases'");
  const idxSuppliers = sql.indexOf("'suppliers'");
  assert.ok(idxPurItems > 0 && idxPurchases > idxPurItems && idxSuppliers > idxPurchases);

  // Linked login employee accounts preserved (both active AND inactive profiles, plus auth_user_id & profile_id)
  assert.ok(sql.includes("auth_user_id"));
  assert.ok(sql.includes("profile_id"));
  assert.ok(sql.includes("WHERE p.employee_id = e.id"));
  assert.equal(/WHERE p\.employee_id = e\.id\s+AND p\.active IS TRUE/i.test(sql), false);

  // Globally unique storage_rules IDs per tenant
  assert.ok(sql.includes("'RULE-' || v_tenant || '-TAB'"));
  assert.ok(sql.includes("'RULE-' || v_tenant || '-DRP'"));
});

test("TEST 4 – Backup & Store UI Audit: accurate reset scope warning, backup recommendation, and preserved local configs", () => {
  const backupSrc = fs.readFileSync(
    path.resolve(__dirname, "..", "src/routes/_app/backup.tsx"),
    "utf8"
  );
  const storeSrc = fs.readFileSync(
    path.resolve(__dirname, "..", "src/lib/store.ts"),
    "utf8"
  );

  // Accurate warning text & backup recommendation
  assert.ok(backupSrc.includes("What will remain intact:"));
  assert.ok(backupSrc.includes("Shop Identity, Login Accounts &amp; Subscription Plan"));
  assert.ok(backupSrc.includes("Download Backup") || backupSrc.includes("Backup"));
  assert.equal(backupSrc.includes("GST profile & business settings"), false);
  assert.ok(backupSrc.includes("if (resetting) return;"));

  // Store local reset preserves settings/configs
  const resetFnSlice = storeSrc.slice(
    storeSrc.indexOf("resetTenantLocalState()"),
    storeSrc.indexOf("resetAll()")
  );
  assert.ok(resetFnSlice.includes("gstProfile: preservedGst"));
  assert.ok(resetFnSlice.includes("storageSettings: preservedStorageSettings"));
  assert.ok(resetFnSlice.includes("storageRules: preservedStorageRules"));
});

test("TEST 5 – Security & Atomicity Simulation (Disposable Test Tenants): authz, isolation, employee preservation & rollback", () => {
  function createMockDb() {
    return {
      tenants: [
        { id: "T_TEST_A", name: "Test Pharmacy A", active: true },
        { id: "T_TEST_B", name: "Test Pharmacy B", active: true },
      ],
      clients: [
        { id: "CL-A", tenant_id: "T_TEST_A", subscription_plan: "pro" },
        { id: "CL-B", tenant_id: "T_TEST_B", subscription_plan: "basic" },
      ],
      portal_admin_users: [{ user_id: "u-superadmin", is_active: true }],
      profiles: [
        { id: "u-admin-a", tenant_id: "T_TEST_A", role: "Admin", active: true, employee_id: "EMP-A-ADMIN", name: "Admin A" },
        { id: "u-inactive-admin-a", tenant_id: "T_TEST_A", role: "Admin", active: false, employee_id: "EMP-A-INACTIVE", name: "Inactive Admin" },
        { id: "u-cashier-a", tenant_id: "T_TEST_A", role: "Cashier", active: true, employee_id: "EMP-A-CASHIER", name: "Cashier A" },
        { id: "u-pharm-a", tenant_id: "T_TEST_A", role: "Pharmacist", active: true, employee_id: "EMP-A-PHARM", name: "Pharm A" },
        { id: "u-admin-b", tenant_id: "T_TEST_B", role: "Admin", active: true, employee_id: "EMP-B-ADMIN", name: "Admin B" },
      ],
      employees: [
        { id: "EMP-A-ADMIN", tenant_id: "T_TEST_A", auth_user_id: "u-admin-a", profile_id: "u-admin-a" },
        { id: "EMP-A-INACTIVE", tenant_id: "T_TEST_A", auth_user_id: null, profile_id: null },
        { id: "EMP-A-CASHIER", tenant_id: "T_TEST_A", auth_user_id: "u-cashier-a", profile_id: null },
        { id: "EMP-A-PHARM", tenant_id: "T_TEST_A", auth_user_id: null, profile_id: "u-pharm-a" },
        { id: "EMP-A-OPERATIONAL", tenant_id: "T_TEST_A", auth_user_id: null, profile_id: null },
        { id: "EMP-B-OPERATIONAL", tenant_id: "T_TEST_B", auth_user_id: null, profile_id: null },
      ],
      gst_profiles: [{ id: "GST-A", tenant_id: "T_TEST_A" }, { id: "GST-B", tenant_id: "T_TEST_B" }],
      shop_data_entry_settings: [{ tenant_id: "T_TEST_A", fields: { hsn: true } }, { tenant_id: "T_TEST_B", fields: { hsn: false } }],
      storage_settings: [{ tenant_id: "T_TEST_A", rack_count: 5 }, { tenant_id: "T_TEST_B", rack_count: 3 }],
      storage_rules: [{ id: "RULE-T_TEST_A-TAB", tenant_id: "T_TEST_A" }, { id: "RULE-T_TEST_B-TAB", tenant_id: "T_TEST_B" }],
      medicine_catalogue: [{ id: "CAT-1", name: "ACARDIS" }],
      master_companies: [{ id: "MFR-1", name: "ACME" }],
      sale_items: [{ id: "SI-A", tenant_id: "T_TEST_A", sale_id: "S-A" }, { id: "SI-B", tenant_id: "T_TEST_B", sale_id: "S-B" }],
      sales_return_items: [{ id: "SRI-A", tenant_id: "T_TEST_A" }],
      sales_returns: [{ id: "SR-A", tenant_id: "T_TEST_A" }],
      loan_transactions: [{ id: "LT-A", tenant_id: "T_TEST_A" }],
      loans: [{ id: "L-A", tenant_id: "T_TEST_A" }],
      sales: [{ id: "S-A", tenant_id: "T_TEST_A", customer_id: "CUST-A" }, { id: "S-B", tenant_id: "T_TEST_B", customer_id: "CUST-B" }],
      purchase_return_items: [{ id: "PRI-A", tenant_id: "T_TEST_A" }],
      purchase_returns: [{ id: "PR-A", tenant_id: "T_TEST_A" }],
      purchase_items: [{ id: "PI-A", tenant_id: "T_TEST_A" }],
      purchases: [{ id: "P-A", tenant_id: "T_TEST_A", supplier_id: "SUP-A" }],
      storage_movements: [{ id: "SM-A", tenant_id: "T_TEST_A" }],
      stock_adjustments: [{ id: "SA-A", tenant_id: "T_TEST_A" }],
      medicine_barcodes: [{ id: "MB-A", tenant_id: "T_TEST_A" }],
      medicines: [{ id: "MED-A", tenant_id: "T_TEST_A", medicine_master_id: "MM-A" }, { id: "MED-B", tenant_id: "T_TEST_B", medicine_master_id: "MM-B" }],
      tenant_medicine_masters: [{ id: "MM-A", tenant_id: "T_TEST_A" }, { id: "MM-B", tenant_id: "T_TEST_B" }],
      tenant_sequences: [{ tenant_id: "T_TEST_A", seq: 42 }, { tenant_id: "T_TEST_B", seq: 7 }],
      medicine_catalogue_requests: [{ id: "MCR-A", tenant_id: "T_TEST_A" }],
      attendance: [{ id: "ATT-A", tenant_id: "T_TEST_A" }],
      salary_payments: [{ id: "SAL-A", tenant_id: "T_TEST_A" }],
      customers: [{ id: "CUST-A", tenant_id: "T_TEST_A" }, { id: "CUST-B", tenant_id: "T_TEST_B" }],
      suppliers: [{ id: "SUP-A", tenant_id: "T_TEST_A" }, { id: "SUP-B", tenant_id: "T_TEST_B" }],
      finance_entries: [{ id: "FIN-A", tenant_id: "T_TEST_A" }],
      audit_logs: [{ id: "AUD-OLD", tenant_id: "T_TEST_A", action: "sale.created" }],
      portal_audit_logs: [],
    };
  }

  // Exact mirror of 032 SQL function logic with transaction snapshot rollback support
  function executeFnResetSqlModel(db, ctx, pTenantId, pConfirmation, options = {}) {
    const vTenant = String(pTenantId || "").trim();
    const vConf = String(pConfirmation || "").trim();
    const vUid = ctx.uid || null;
    const vJwtClaims = ctx.jwtClaims || {};
    const vJwtRole = String(vJwtClaims.role || "").trim().toLowerCase();
    const vJwtTenant = String(vJwtClaims.app_metadata?.tenant_id || "").trim() || null;
    const vDbRole = String(ctx.dbRole || "").trim().toLowerCase();

    if (!vTenant || vTenant === "T001" || vTenant.toUpperCase().startsWith("T_PROBE")) {
      return { success: false, error: "Invalid shop tenant ID. Operational reset aborted." };
    }
    if (vConf !== "DELETE") {
      return { success: false, error: 'Confirmation phrase "DELETE" (case-sensitive) is required.' };
    }
    if (!db.tenants.some((t) => t.id === vTenant)) {
      return { success: false, error: "Target shop tenant does not exist." };
    }

    // NEVER check ctx.currentUser (`postgres`) to bypass auth!
    if (!vJwtRole || vJwtRole === "anon" || !["authenticated", "service_role"].includes(vJwtRole)) {
      return { success: false, error: "Authentication required: valid Supabase JWT context is required to reset operational data." };
    }

    const isAdmin = (uid) => Boolean(uid && db.portal_admin_users.some((u) => u.user_id === uid && u.is_active === true));
    const isAuthorizedTenantAdmin = (uid, tenant) =>
      Boolean(
        uid &&
        db.profiles.some(
          (p) =>
            p.id === uid &&
            p.active === true &&
            p.tenant_id === tenant &&
            String(p.role).toLowerCase() === "admin" &&
            db.tenants.some((t) => t.id === p.tenant_id && t.active === true)
        ) &&
        (!vJwtTenant || vJwtTenant === tenant)
      );

    let vIsSuperAdmin = false;
    let vActorName = "Shop Admin";
    let vActorRole = "admin";

    if (vJwtRole === "service_role") {
      if (vDbRole === "authenticated" || vDbRole === "anon") {
        return { success: false, error: "Unauthorized: service_role JWT claim rejected under non-service database role." };
      }
      if (vUid) {
        vIsSuperAdmin = isAdmin(vUid);
        if (!vIsSuperAdmin) {
          if (vJwtTenant && vJwtTenant !== vTenant) {
            return { success: false, error: "Unauthorized: Target shop tenant does not match authenticated user tenant scope." };
          }
          if (!isAuthorizedTenantAdmin(vUid, vTenant)) {
            return { success: false, error: "Unauthorized: Only an active Shop Admin of this exact store or Super Admin may reset operational data." };
          }
        }
        vActorName = db.profiles.find((p) => p.id === vUid)?.name || (vIsSuperAdmin ? "Super Admin" : "Shop Admin");
      } else {
        vActorName = "System Service Role";
        vActorRole = "service_role";
      }
    } else {
      if (!vUid) {
        return { success: false, error: "Authentication required to reset shop operational data." };
      }
      vIsSuperAdmin = isAdmin(vUid);
      if (!vIsSuperAdmin) {
        if (vJwtTenant && vJwtTenant !== vTenant) {
          return { success: false, error: "Unauthorized: Target shop tenant does not match authenticated user tenant scope." };
        }
        if (!isAuthorizedTenantAdmin(vUid, vTenant)) {
          return { success: false, error: "Unauthorized: Only an active Shop Admin of this exact store or Super Admin may reset operational data." };
        }
      }
      vActorName = db.profiles.find((p) => p.id === vUid)?.name || (vIsSuperAdmin ? "Super Admin" : "Shop Admin");
    }

    const opTables = [
      "sale_items", "sales_return_items", "sales_returns", "loan_transactions", "loans", "sales",
      "purchase_return_items", "purchase_returns", "purchase_items", "purchases",
      "storage_movements", "stock_adjustments", "medicine_barcodes", "medicines",
      "tenant_medicine_masters", "tenant_sequences", "medicine_catalogue_requests",
      "attendance", "salary_payments", "customers", "suppliers", "finance_entries", "audit_logs",
    ];

    const snapshot = JSON.parse(JSON.stringify(db));
    try {
      const deletedCounts = {};
      let totalDeleted = 0;
      for (const tbl of opTables) {
        if (options.failAtTable === tbl) {
          throw new Error(`Simulated FK error on ${tbl}`);
        }
        const before = db[tbl].length;
        db[tbl] = db[tbl].filter((r) => r.tenant_id !== vTenant);
        const count = before - db[tbl].length;
        deletedCounts[tbl] = count;
        totalDeleted += count;
      }
      const empBefore = db.employees.length;
      db.employees = db.employees.filter((e) => {
        if (e.tenant_id !== vTenant) return true;
        if (e.auth_user_id || e.profile_id) return true;
        if (db.profiles.some((p) => p.employee_id === e.id)) return true;
        return false;
      });
      const empDeleted = empBefore - db.employees.length;
      deletedCounts.employees = empDeleted;
      totalDeleted += empDeleted;

      db.audit_logs.push({ id: "AUD-NEW", tenant_id: vTenant, actor: vActorName, action: "tenant.operational_reset" });
      db.portal_audit_logs.push({
        id: "AUDIT-NEW",
        actor_name: vActorName,
        actor_role: vIsSuperAdmin ? "superadmin" : vActorRole,
        action: "TENANT_OPERATIONAL_DATA_RESET",
        entity_id: vTenant,
      });

      return { success: true, tenant_id: vTenant, total_deleted: totalDeleted, deleted_counts: deletedCounts };
    } catch (err) {
      Object.keys(db).forEach((k) => {
        db[k] = snapshot[k];
      });
      throw err;
    }
  }

  // 1) Even when currentUser = 'postgres', missing JWT context MUST FAIL CLOSED
  {
    const db = createMockDb();
    const res = executeFnResetSqlModel(db, { currentUser: "postgres", uid: null, jwtClaims: {} }, "T_TEST_A", "DELETE");
    assert.equal(res.success, false);
    assert.equal(db.sales.filter((s) => s.tenant_id === "T_TEST_A").length, 1);
  }

  // 2) Anon / unauthenticated caller rejected
  {
    const db = createMockDb();
    const res = executeFnResetSqlModel(db, { currentUser: "postgres", uid: null, jwtClaims: { role: "anon" } }, "T_TEST_A", "DELETE");
    assert.equal(res.success, false);
  }

  // 3) Cross-tenant Shop Admin B cannot reset Shop A
  {
    const db = createMockDb();
    const res = executeFnResetSqlModel(
      db,
      { currentUser: "postgres", dbRole: "authenticated", uid: "u-admin-b", jwtClaims: { role: "authenticated", app_metadata: { tenant_id: "T_TEST_B" } } },
      "T_TEST_A",
      "DELETE"
    );
    assert.equal(res.success, false);
    assert.equal(db.medicines.filter((m) => m.tenant_id === "T_TEST_A").length, 1);
  }

  // 4) Non-Admin staff (Cashier, Pharmacist) and inactive Admin cannot reset
  for (const uid of ["u-cashier-a", "u-pharm-a", "u-inactive-admin-a"]) {
    const db = createMockDb();
    const res = executeFnResetSqlModel(
      db,
      { currentUser: "postgres", dbRole: "authenticated", uid, jwtClaims: { role: "authenticated", app_metadata: { tenant_id: "T_TEST_A" } } },
      "T_TEST_A",
      "DELETE"
    );
    assert.equal(res.success, false, `Expected role for ${uid} to be rejected`);
    assert.equal(db.customers.filter((c) => c.tenant_id === "T_TEST_A").length, 1);
  }

  // 5) Downgraded DB role spoofing service_role claim rejected
  {
    const db = createMockDb();
    const res = executeFnResetSqlModel(
      db,
      { currentUser: "postgres", dbRole: "authenticated", uid: null, jwtClaims: { role: "service_role" } },
      "T_TEST_A",
      "DELETE"
    );
    assert.equal(res.success, false);
  }

  // 6) Active Shop Admin of T_TEST_A resets ONLY T_TEST_A; preserves T_TEST_B, ALL profile-linked employees (incl inactive), settings & catalogue
  {
    const db = createMockDb();
    const res = executeFnResetSqlModel(
      db,
      { currentUser: "postgres", dbRole: "authenticated", uid: "u-admin-a", jwtClaims: { role: "authenticated", app_metadata: { tenant_id: "T_TEST_A" } } },
      "T_TEST_A",
      "DELETE"
    );
    assert.equal(res.success, true);

    // Operational tables cleared for T_TEST_A
    assert.equal(db.sale_items.filter((r) => r.tenant_id === "T_TEST_A").length, 0);
    assert.equal(db.sales.filter((r) => r.tenant_id === "T_TEST_A").length, 0);
    assert.equal(db.medicines.filter((r) => r.tenant_id === "T_TEST_A").length, 0);
    assert.equal(db.tenant_medicine_masters.filter((r) => r.tenant_id === "T_TEST_A").length, 0);
    assert.equal(db.tenant_sequences.filter((r) => r.tenant_id === "T_TEST_A").length, 0);
    assert.equal(db.customers.filter((r) => r.tenant_id === "T_TEST_A").length, 0);
    assert.equal(db.suppliers.filter((r) => r.tenant_id === "T_TEST_A").length, 0);
    assert.equal(db.attendance.filter((r) => r.tenant_id === "T_TEST_A").length, 0);
    assert.equal(db.salary_payments.filter((r) => r.tenant_id === "T_TEST_A").length, 0);

    // Unlinked operational employee deleted; ALL 4 profile/login employees preserved (including EMP-A-INACTIVE!)
    assert.equal(db.employees.some((e) => e.id === "EMP-A-OPERATIONAL"), false);
    assert.equal(db.employees.some((e) => e.id === "EMP-A-ADMIN"), true);
    assert.equal(db.employees.some((e) => e.id === "EMP-A-INACTIVE"), true);
    assert.equal(db.employees.some((e) => e.id === "EMP-A-CASHIER"), true);
    assert.equal(db.employees.some((e) => e.id === "EMP-A-PHARM"), true);

    // Fresh audit trail written cleanly
    assert.equal(db.audit_logs.filter((r) => r.tenant_id === "T_TEST_A").length, 1);
    assert.equal(db.audit_logs[0].action, "tenant.operational_reset");
    assert.equal(db.portal_audit_logs.length, 1);

    // Preserved identity, logins, GST, settings, catalogue, and second tenant T_TEST_B 100% intact
    assert.equal(db.tenants.length, 2);
    assert.equal(db.clients.length, 2);
    assert.equal(db.profiles.length, 5);
    assert.equal(db.gst_profiles.length, 2);
    assert.equal(db.shop_data_entry_settings.length, 2);
    assert.equal(db.storage_settings.length, 2);
    assert.equal(db.storage_rules.length, 2);
    assert.equal(db.medicine_catalogue.length, 1);
    assert.equal(db.master_companies.length, 1);
    assert.equal(db.medicines.filter((r) => r.tenant_id === "T_TEST_B").length, 1);
    assert.equal(db.sales.filter((r) => r.tenant_id === "T_TEST_B").length, 1);
    assert.equal(db.employees.some((e) => e.id === "EMP-B-OPERATIONAL"), true);
  }

  // 7) Super Admin & trusted service_role allowed
  {
    const db = createMockDb();
    const superRes = executeFnResetSqlModel(
      db,
      { currentUser: "postgres", dbRole: "authenticated", uid: "u-superadmin", jwtClaims: { role: "authenticated" } },
      "T_TEST_A",
      "DELETE"
    );
    assert.equal(superRes.success, true);
    assert.equal(db.portal_audit_logs[0].actor_role, "superadmin");

    const db2 = createMockDb();
    const svcRes = executeFnResetSqlModel(
      db2,
      { currentUser: "postgres", dbRole: "service_role", uid: null, jwtClaims: { role: "service_role" } },
      "T_TEST_A",
      "DELETE"
    );
    assert.equal(svcRes.success, true);
  }

  // 8) Atomic rollback on mid-transaction FK/SQL error restores all tables cleanly
  {
    const db = createMockDb();
    assert.throws(
      () =>
        executeFnResetSqlModel(
          db,
          { currentUser: "postgres", dbRole: "authenticated", uid: "u-admin-a", jwtClaims: { role: "authenticated", app_metadata: { tenant_id: "T_TEST_A" } } },
          "T_TEST_A",
          "DELETE",
          { failAtTable: "medicines" }
        ),
      /Simulated FK error/
    );
    // Everything rolled back — sale_items & sales deleted before 'medicines' must be restored!
    assert.equal(db.sale_items.filter((r) => r.tenant_id === "T_TEST_A").length, 1);
    assert.equal(db.sales.filter((r) => r.tenant_id === "T_TEST_A").length, 1);
    assert.equal(db.medicines.filter((r) => r.tenant_id === "T_TEST_A").length, 1);
  }
});
