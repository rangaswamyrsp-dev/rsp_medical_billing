/**
 * RSP MediBill – Dynamic Supplier Dropdown & Add New Supplier Popup Tests
 */

const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("typescript");

function loadTsModule(relPath, customRequire = {}) {
  const fullPath = path.resolve(__dirname, "..", relPath);
  const src = fs.readFileSync(fullPath, "utf8");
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

let mockAuthOk = true;
let mockDbSuppliers = [
  {
    id: "S101",
    tenant_id: "tenant-a",
    name: "Ambikaa Medineeds",
    phone: "9876543210",
    email: "orders@ambikaa.in",
    gstin: "29ABCDE1234F1Z5",
    address: "Bengaluru",
    created_at: "2026-10-01T00:00:00Z",
    updated_at: "2026-10-01T00:00:00Z",
  },
  {
    id: "S202",
    tenant_id: "tenant-b",
    name: "Other Shop Distributor",
    phone: "9998887776",
    email: null,
    gstin: "27ZZZZZ1111A1Z2",
    address: "Mumbai",
    created_at: "2026-10-02T00:00:00Z",
    updated_at: "2026-10-02T00:00:00Z",
  },
];

let rpcCalledWith = [];
let directInserts = [];
let useRpcSuccess = true;

const suppliersMod = loadTsModule("src/lib/suppliers-supabase.ts", {
  "@/lib/supabase": {
    supabase: {
      from: (table) => {
        assert.equal(table, "suppliers");
        return {
          select: () => ({
            eq: (_col, val) => ({
              order: async () => ({
                data: mockDbSuppliers.filter((r) => r.tenant_id === val),
                error: null,
              }),
            }),
          }),
          insert: async (row) => {
            directInserts.push(row);
            mockDbSuppliers.push({ ...row, updated_at: new Date().toISOString() });
            return { error: null };
          },
          update: () => ({
            eq: () => ({
              eq: async () => ({ error: null }),
            }),
          }),
          delete: () => ({
            eq: () => ({
              eq: async () => ({ error: null }),
            }),
          }),
        };
      },
      rpc: async (name, params) => {
        rpcCalledWith.push({ name, params });
        if (!useRpcSuccess) {
          throw new Error("RPC not deployed");
        }
        const newRow = {
          id: "S" + (900 + mockDbSuppliers.length),
          tenant_id: params.p_tenant_id,
          name: params.p_name,
          phone: params.p_phone,
          email: params.p_email,
          gstin: params.p_gstin,
          address: params.p_address,
          created_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        };
        mockDbSuppliers.push(newRow);
        return { data: { success: true, supplier: newRow }, error: null };
      },
    },
  },
  "@/lib/shop-auth-supabase": {
    ensureShopSupabaseSession: async (tid) =>
      mockAuthOk
        ? { ok: true, uid: "uid-1", tenant_id: tid }
        : { ok: false, error: "Invalid Shop Admin authentication session." },
  },
});

test("TEST 1 – sb_fetchSuppliers strictly isolates current tenant and rejects other tenants", async () => {
  const resA = await suppliersMod.sb_fetchSuppliers("tenant-a");
  assert.equal(resA.error, null);
  assert.equal(resA.suppliers.length, 1);
  assert.equal(resA.suppliers[0].name, "Ambikaa Medineeds");

  const resB = await suppliersMod.sb_fetchSuppliers("tenant-b");
  assert.equal(resB.suppliers.length, 1);
  assert.equal(resB.suppliers[0].name, "Other Shop Distributor");

  const resEmpty = await suppliersMod.sb_fetchSuppliers("tenant-c");
  assert.equal(resEmpty.suppliers.length, 0);
});

test("TEST 2 – deduplicateSuppliers removes duplicates and preserves IDs sorted A-Z", () => {
  const deduped = suppliersMod.deduplicateSuppliers([
    { id: "S2", name: "Zeta Distributors", gstin: "29AAAAA0000A1Z5" },
    { id: "S1", name: "Alpha Meds" },
    { id: "S1", name: "Alpha Meds" },
    { id: "S3", name: "alpha   meds" }, // normalized duplicate without distinct GSTIN
  ]);
  assert.equal(deduped.length, 2);
  assert.equal(deduped[0].id, "S1");
  assert.equal(deduped[1].id, "S2");
});

test("TEST 3 – validateSupplierInput enforces required Supplier Name and validates Phone, Email & GSTIN", () => {
  assert.match(suppliersMod.validateSupplierInput({ name: "   " }) || "", /required/i);
  assert.match(
    suppliersMod.validateSupplierInput({ name: "Valid Pharma", phone: "12345" }) || "",
    /phone/i
  );
  assert.match(
    suppliersMod.validateSupplierInput({ name: "Valid Pharma", email: "not-an-email" }) || "",
    /email/i
  );
  assert.match(
    suppliersMod.validateSupplierInput({ name: "Valid Pharma", gstin: "BADGSTIN" }) || "",
    /GSTIN/i
  );

  // Valid full payload passes
  assert.equal(
    suppliersMod.validateSupplierInput({
      name: "Kundan Pharma",
      phone: "9876543210",
      email: "sales@kundan.in",
      gstin: "29ABCDE1234F1Z5",
      address: "MG Road",
    }),
    null
  );

  // Required-only payload passes cleanly
  assert.equal(suppliersMod.validateSupplierInput({ name: "Simple Pharma" }), null);
});

test("TEST 4 – findDuplicateSupplier blocks same name/GSTIN while permitting distinct GSTIN branches", () => {
  const existing = [
    { id: "S101", name: "Ambikaa Medineeds", gstin: "29ABCDE1234F1Z5" },
    { id: "S102", name: "City Wholesale" },
  ];

  // Exact/case-insensitive name duplicate
  assert.equal(
    suppliersMod.findDuplicateSupplier(existing, { name: "  city   wholesale  " }).reason,
    "name"
  );

  // Duplicate GSTIN even with different name
  assert.equal(
    suppliersMod.findDuplicateSupplier(existing, {
      name: "Completely Different Name",
      gstin: "29abcde1234f1z5",
    }).reason,
    "gstin"
  );

  // Legitimately distinct branch with same name but different valid GSTIN is allowed
  assert.equal(
    suppliersMod.findDuplicateSupplier(existing, {
      name: "Ambikaa Medineeds",
      gstin: "27QWERT1234F1Z9",
    }),
    null
  );
});

test("TEST 5 – sb_createSupplierSecure enforces session auth, blocks duplicates, saves via RPC, and falls back to RLS insert", async () => {
  rpcCalledWith = [];
  directInserts = [];
  mockAuthOk = false;

  // Unauthenticated session blocked
  const unauthRes = await suppliersMod.sb_createSupplierSecure("tenant-a", {
    name: "New Health Pharma",
  });
  assert.match(unauthRes.error || "", /authentication session|sign in/i);

  // Duplicate rejected before insert
  mockAuthOk = true;
  const dupRes = await suppliersMod.sb_createSupplierSecure("tenant-a", {
    name: "ambikaa medineeds",
  });
  assert.match(dupRes.error || "", /already exists/i);
  assert.equal(rpcCalledWith.length, 0);

  // Valid creation for tenant-a succeeds via server-verified RPC
  useRpcSuccess = true;
  const okRes = await suppliersMod.sb_createSupplierSecure("tenant-a", {
    name: "Medplus Agency",
    phone: "9123456780",
    gstin: "29ZZZZZ1234F1Z2",
  });
  assert.equal(okRes.error, null);
  assert.equal(okRes.supplier.name, "Medplus Agency");
  assert.equal(rpcCalledWith[0].name, "fn_create_supplier_for_current_tenant");

  // Created supplier appears in tenant-a dynamic fetch (shared with Suppliers page) & NOT tenant-b
  const afterA = await suppliersMod.sb_fetchSuppliers("tenant-a");
  assert.ok(afterA.suppliers.some((s) => s.id === okRes.supplier.id && s.name === "Medplus Agency"));
  const afterB = await suppliersMod.sb_fetchSuppliers("tenant-b");
  assert.equal(afterB.suppliers.some((s) => s.name === "Medplus Agency"), false);

  // Fallback to RLS insert when RPC is unavailable
  useRpcSuccess = false;
  const fallbackRes = await suppliersMod.sb_createSupplierSecure("tenant-a", {
    name: "Sunrise Distributors",
  });
  assert.equal(fallbackRes.error, null);
  assert.equal(directInserts.length, 1);
  assert.equal(directInserts[0].tenant_id, "tenant-a");
});

test("TEST 6 – UI & SQL Static Verification: Dynamic dropdown, No hardcoded options, Loading/Empty/+Add New, Popup & Migration 031", () => {
  const entrySrc = fs.readFileSync(
    path.resolve(__dirname, "..", "src/components/medicines/MedicineMasterCatalogueEntry.tsx"),
    "utf8"
  );
  const dialogSrc = fs.readFileSync(
    path.resolve(__dirname, "..", "src/components/medicines/AddSupplierDialog.tsx"),
    "utf8"
  );
  const migration031 = fs.readFileSync(
    path.resolve(__dirname, "..", "supabase/migrations/portal/031_supplier_tenant_uniqueness_and_security.sql"),
    "utf8"
  );

  // Dropdown checks
  assert.equal(entrySrc.includes('<option value="Opening Stock">'), false);
  assert.ok(entrySrc.includes("Loading suppliers..."));
  assert.ok(entrySrc.includes("No suppliers found"));
  assert.ok(entrySrc.includes("+ Add New Supplier"));
  assert.ok(entrySrc.includes("actions.syncSuppliers"));
  assert.ok(entrySrc.includes("setPurchaseSupplierId(newSupplier.id)"));

  // Popup checks
  assert.ok(dialogSrc.includes("Add New Supplier"));
  assert.ok(dialogSrc.includes("Supplier Name"));
  assert.ok(dialogSrc.includes("Phone Number"));
  assert.ok(dialogSrc.includes("GSTIN"));
  assert.ok(dialogSrc.includes("Email"));
  assert.ok(dialogSrc.includes("Address"));
  assert.ok(dialogSrc.includes("Save Supplier"));
  assert.ok(dialogSrc.includes("Cancel"));
  assert.ok(dialogSrc.includes("disabled={saving}"));
  assert.ok(dialogSrc.includes("max-w-md w-[calc(100vw-2rem)]"));

  // SQL checks
  assert.ok(migration031.includes("fn_create_supplier_for_current_tenant"));
  assert.ok(migration031.includes("WHERE p.id = v_uid"));
  assert.ok(migration031.includes("REVOKE ALL ON FUNCTION public.fn_create_supplier_for_current_tenant"));
});
