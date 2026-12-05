/**
 * RSP MediBill – Phase 3 Tests: Medicine Target Types Management
 * Tests default types seeding, custom type add/edit/disable, duplicate rejection,
 * in-use deletion protection, tenant isolation, and SQL migration 033 security invariants.
 */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadTsModule(relPath, customRequire = {}, cache = new Map()) {
  const fullPath = path.resolve(__dirname, "..", relPath);
  if (cache.has(fullPath)) return cache.get(fullPath).exports;
  const mod = { exports: {} };
  cache.set(fullPath, mod);
  const src = fs
    .readFileSync(fullPath, "utf8")
    .replace(/\bimport\.meta\.env\b/g, "({ VITE_SUPABASE_URL: 'https://example.supabase.co', VITE_SUPABASE_ANON_KEY: 'anon' })");
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const fn = new Function("exports", "require", "module", "__filename", "__dirname", transpiled.outputText);
  fn(
    mod.exports,
    (id) => {
      if (customRequire[id]) return customRequire[id];
      if (id.startsWith("@/")) {
        const mapped = path.join("src", id.slice(2)) + (id.endsWith(".ts") ? "" : ".ts");
        if (fs.existsSync(path.resolve(__dirname, "..", mapped))) {
          return loadTsModule(mapped, customRequire, cache);
        }
      }
      if (id.startsWith("./") || id.startsWith("../")) {
        const resolved = path.resolve(path.dirname(fullPath), id + (id.endsWith(".ts") ? "" : ".ts"));
        const rel = path.relative(path.resolve(__dirname, ".."), resolved);
        if (fs.existsSync(resolved)) {
          return loadTsModule(rel, customRequire, cache);
        }
      }
      return require(id);
    },
    mod,
    fullPath,
    path.dirname(fullPath)
  );
  return mod.exports;
}

function createTenantAwareMockSupabase() {
  const rows = [];
  let activeTenant = "T_SHOP_A";
  let nextUuid = 1;

  const mockSupabase = {
    from: (table) => {
      assert.equal(table, "tenant_medicine_types");
      return {
        select: () => ({
          eq: (_col, tid) => ({
            order: () => ({
              order: async () => {
                // Enforce simulated RLS: return only rows matching caller's activeTenant AND requested tid
                const data = rows.filter((r) => r.tenant_id === tid && r.tenant_id === activeTenant);
                return { data, error: null };
              },
            }),
          }),
        }),
        insert: (payload) => ({
          select: () => ({
            single: async () => {
              if (payload.tenant_id !== activeTenant) {
                return { data: null, error: { message: "new row violates row-level security policy" } };
              }
              const dup = rows.find(
                (r) => r.tenant_id === payload.tenant_id && r.normalized_name === payload.normalized_name
              );
              if (dup) {
                return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint" } };
              }
              const rec = { ...payload, id: `uuid-${nextUuid++}` };
              rows.push(rec);
              return { data: rec, error: null };
            },
          }),
        }),
        update: (patch) => ({
          eq: (_c1, tid) => ({
            eq: (_c2, id) => ({
              select: () => ({
                single: async () => {
                  const idx = rows.findIndex((r) => r.id === id && r.tenant_id === tid && r.tenant_id === activeTenant);
                  if (idx < 0) return { data: null, error: { message: "Row not found or RLS denied" } };
                  if (patch.normalized_name) {
                    const dup = rows.find(
                      (r) => r.id !== id && r.tenant_id === tid && r.normalized_name === patch.normalized_name
                    );
                    if (dup) return { data: null, error: { code: "23505", message: "duplicate key" } };
                  }
                  rows[idx] = { ...rows[idx], ...patch };
                  return { data: rows[idx], error: null };
                },
              }),
            }),
          }),
        }),
        delete: () => ({
          eq: (_c1, tid) => ({
            eq: async (_c2, id) => {
              const idx = rows.findIndex((r) => r.id === id && r.tenant_id === tid && r.tenant_id === activeTenant);
              if (idx < 0) return { error: { message: "Row not found or RLS denied" } };
              rows.splice(idx, 1);
              return { error: null };
            },
          }),
        }),
      };
    },
    rpc: async (fnName, params) => {
      assert.equal(fnName, "fn_seed_tenant_medicine_types");
      return { data: 0, error: null };
    },
  };

  return {
    rows,
    setActiveTenant: (t) => {
      activeTenant = t;
    },
    mockSupabase,
  };
}

test("PHASE 3.1 – All 17 predefined default medicine types are centrally defined and buildable per tenant", () => {
  const { mockSupabase } = createTenantAwareMockSupabase();
  const typesSvc = loadTsModule("src/lib/medicine-types-service.ts", {
    "@/lib/supabase": { supabase: mockSupabase },
    "@/lib/shop-auth-supabase": { ensureShopSupabaseSession: async () => ({ ok: true }) },
  });

  const requiredNames = [
    "Tablet", "Capsule", "Syrup", "Liquid", "Suspension", "Drops",
    "Injection", "Ampoule", "Vial", "Powder", "Ointment", "Cream", "Gel",
    "Unit", "Baby Products", "Face Wash", "General Products",
  ];

  const seeded = typesSvc.buildDefaultTenantMedicineTypes("T_SHOP_A");
  assert.equal(seeded.length, requiredNames.length);
  for (const name of requiredNames) {
    assert.ok(seeded.some((t) => t.name === name && t.is_default === true && t.is_active === true), `Missing default type ${name}`);
  }
});

test("PHASE 3.2 – Custom type creation, duplicate rejection, in-use delete block, and disable preserving existing records", async () => {
  const { rows, setActiveTenant, mockSupabase } = createTenantAwareMockSupabase();
  const typesSvc = loadTsModule("src/lib/medicine-types-service.ts", {
    "@/lib/supabase": { supabase: mockSupabase },
    "@/lib/shop-auth-supabase": { ensureShopSupabaseSession: async () => ({ ok: true }) },
  });

  // Seed Shop A defaults into mock table
  const defaultsA = typesSvc.buildDefaultTenantMedicineTypes("T_SHOP_A");
  defaultsA.forEach((d, idx) => rows.push({ ...d, id: `def-a-${idx}` }));

  // 1) Create custom type 'Respules'
  const createOk = await typesSvc.sb_createTenantMedicineType(
    "T_SHOP_A",
    { name: "Respules", category: "Injectables", description: "Nebuliser capsules" },
    rows
  );
  assert.equal(createOk.error, null);
  assert.equal(createOk.type.name, "Respules");
  assert.equal(createOk.type.normalized_name, "RESPULES");
  assert.equal(createOk.type.is_default, false);

  // 2) Duplicate rejection (case/spacing insensitive)
  const createDup = await typesSvc.sb_createTenantMedicineType(
    "T_SHOP_A",
    { name: "  respules  ", category: "Injectables" },
    rows
  );
  assert.match(createDup.error || "", /already exists/i);

  const dupDefault = await typesSvc.sb_createTenantMedicineType(
    "T_SHOP_A",
    { name: "baby-products", category: "Baby Care" },
    rows
  );
  assert.match(dupDefault.error || "", /already exists/i);

  // 3) Create second unused custom type 'Bandage' and verify edit + delete when unused
  const unusedOk = await typesSvc.sb_createTenantMedicineType("T_SHOP_A", { name: "Bandage" }, rows);
  assert.equal(unusedOk.error, null);
  const editOk = await typesSvc.sb_updateTenantMedicineType(
    "T_SHOP_A",
    unusedOk.type.id,
    { name: "Surgical Tape", category: "General Medical" },
    rows
  );
  assert.equal(editOk.error, null);
  assert.equal(editOk.type.name, "Surgical Tape");

  const delUnused = await typesSvc.sb_deleteTenantMedicineType("T_SHOP_A", unusedOk.type.id, rows, [], []);
  assert.equal(delUnused.error, null);

  // 4) In-use deletion protection: Respules referenced by medicine & rule MUST NOT be deleted
  const meds = [
    { id: "MED-1", name: "BUDECORT RESPULES", type: "Respules", rack: "2", box_no: "Box-3", batch: "R1", mrp: 100, gst: 5, stock: 10, expiry: "2027-10" },
  ];
  const rules = [
    { id: "RULE-A-1", tenant_id: "T_SHOP_A", name: "Respule Rule", medicine_types: ["Respules"] },
  ];
  const delInUse = await typesSvc.sb_deleteTenantMedicineType("T_SHOP_A", createOk.type.id, rows, meds, rules);
  assert.match(delInUse.error || "", /Cannot delete.*Disable\/archive/i);

  // 5) Safe Disable/Archive instead: existing medicine record & rack assignment remain completely intact
  const disableOk = await typesSvc.sb_updateTenantMedicineType(
    "T_SHOP_A",
    createOk.type.id,
    { is_active: false },
    rows
  );
  assert.equal(disableOk.error, null);
  assert.equal(disableOk.type.is_active, false);
  assert.equal(meds[0].rack, "2");
  assert.equal(meds[0].box_no, "Box-3");

  // 6) Tenant isolation: Shop B cannot fetch, edit, or delete Shop A custom types
  setActiveTenant("T_SHOP_B");
  const crossFetch = await typesSvc.sb_fetchTenantMedicineTypes("T_SHOP_A");
  assert.equal(crossFetch.types.some((t) => t.name === "Respules"), false);
  const crossEdit = await typesSvc.sb_updateTenantMedicineType("T_SHOP_B", createOk.type.id, { is_active: true }, rows);
  assert.match(crossEdit.error || "", /Unauthorized/i);
  const crossDel = await typesSvc.sb_deleteTenantMedicineType("T_SHOP_B", createOk.type.id, rows, [], []);
  assert.match(crossDel.error || "", /Unauthorized/i);
});

test("PHASE 3.3 – Migration 033 SQL Audit: constraints, in-use delete trigger, tenant RLS, and non-destructive seeding", () => {
  const sql = fs.readFileSync(
    path.resolve(__dirname, "..", "supabase/migrations/portal/033_tenant_medicine_types.sql"),
    "utf8"
  );

  // Table, unique constraint, and indexes
  assert.ok(sql.includes("CREATE TABLE IF NOT EXISTS public.tenant_medicine_types"));
  assert.ok(sql.includes("CONSTRAINT uq_tenant_medicine_type_norm UNIQUE (tenant_id, normalized_name)"));
  assert.ok(sql.includes("REFERENCES public.master_medicine_types(id)"));

  // In-use protection trigger & normalize trigger
  assert.ok(sql.includes("trg_tenant_medicine_types_protect_in_use"));
  assert.ok(sql.includes("BEFORE DELETE ON public.tenant_medicine_types"));
  assert.ok(sql.includes("ON CONFLICT (tenant_id, normalized_name) DO NOTHING"));

  // Strict RLS & revoked PUBLIC/anon
  assert.ok(sql.includes("ENABLE ROW LEVEL SECURITY"));
  assert.ok(sql.includes("REVOKE ALL ON TABLE public.tenant_medicine_types FROM PUBLIC, anon"));
  assert.ok(sql.includes("public.is_admin()"));
  assert.ok(sql.includes("public.is_authorized_tenant_user"));
  assert.equal(/USING\s*\(\s*true\s*\)/i.test(sql), false);

  // Never deletes or mutates existing operational tables in executable SQL
  const executableSql = sql
    .replace(/--.*$/gm, "")
    .replace(/\/\*[\s\S]*?\*\//g, "");
  assert.equal(/DELETE\s+FROM\s+public\.medicines\b/i.test(executableSql), false);
  assert.equal(/DELETE\s+FROM\s+public\.storage_rules\b/i.test(executableSql), false);
  assert.equal(/\bTRUNCATE\b/i.test(executableSql), false);
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"));
});
