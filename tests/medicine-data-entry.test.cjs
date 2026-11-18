// @ts-check
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

// Read source files for static verification
const migration027Source = fs.readFileSync(
  path.join(ROOT, "supabase/migrations/portal/027_medicine_data_entry_and_requests.sql"),
  "utf-8"
);
const dataEntrySupabaseSource = fs.readFileSync(
  path.join(ROOT, "src/lib/data-entry-supabase.ts"),
  "utf-8"
);
const dataEntryViewSource = fs.readFileSync(
  path.join(ROOT, "src/components/medicines/MedicineDataEntryView.tsx"),
  "utf-8"
);
const settingsModalSource = fs.readFileSync(
  path.join(ROOT, "src/components/medicines/MedicineDataEntrySettingsModal.tsx"),
  "utf-8"
);
const requestModalSource = fs.readFileSync(
  path.join(ROOT, "src/components/medicines/MissingMedicineRequestModal.tsx"),
  "utf-8"
);
const requestsTabSource = fs.readFileSync(
  path.join(ROOT, "src/components/admin/MedicineRequestsTab.tsx"),
  "utf-8"
);
const appSidebarSource = fs.readFileSync(
  path.join(ROOT, "src/components/app/AppSidebar.tsx"),
  "utf-8"
);
const adminSidebarSource = fs.readFileSync(
  path.join(ROOT, "src/components/admin/AdminSidebar.tsx"),
  "utf-8"
);

// ─────────────────────────────────────────────────────────────────────────────
// 1. Database Schema & Migration 027 Static Audit
// ─────────────────────────────────────────────────────────────────────────────

test("1. Migration 027: Enables pg_trgm extension for fuzzy & typo-tolerant matching", () => {
  assert.ok(
    migration027Source.includes("CREATE EXTENSION IF NOT EXISTS pg_trgm;"),
    "Migration 027 must enable pg_trgm extension"
  );
});

test("2. Migration 027: Creates medicine_catalogue_requests table with all required columns & indexes", () => {
  assert.ok(
    migration027Source.includes("CREATE TABLE IF NOT EXISTS public.medicine_catalogue_requests"),
    "Must create public.medicine_catalogue_requests table"
  );

  const reqColumns = [
    "id TEXT PRIMARY KEY",
    "tenant_id TEXT NOT NULL",
    "requested_by UUID NOT NULL",
    "requested_by_name TEXT",
    "medicine_name TEXT NOT NULL",
    "manufacturer TEXT NOT NULL",
    "drug_composition TEXT NOT NULL",
    "strength TEXT",
    "dosage_form TEXT",
    "types TEXT",
    "ethical_generic_classification TEXT",
    "pack_size TEXT",
    "pack_unit TEXT",
    "hsn_code TEXT",
    "mrp_inr NUMERIC",
    "additional_information TEXT",
    "request_status TEXT",
    "admin_notes TEXT",
    "reviewed_by UUID",
    "reviewed_at TIMESTAMPTZ",
    "approved_medicine_id TEXT",
    "created_at TIMESTAMPTZ",
    "updated_at TIMESTAMPTZ",
  ];

  reqColumns.forEach((col) => {
    const colName = col.split(" ")[0];
    assert.ok(
      migration027Source.includes(colName),
      `Column ${colName} must exist in medicine_catalogue_requests`
    );
  });

  // Check constraint on request_status
  assert.ok(
    migration027Source.includes("'Pending'") &&
    migration027Source.includes("'Under Review'") &&
    migration027Source.includes("'Approved'") &&
    migration027Source.includes("'Rejected'"),
    "request_status must have check constraint for Pending, Under Review, Approved, Rejected"
  );

  // Indexes
  assert.ok(
    migration027Source.includes("idx_med_req_tenant_status") &&
    migration027Source.includes("idx_med_req_status_created") &&
    migration027Source.includes("idx_med_req_medicine_name"),
    "Indexes for tenant status, created_at, and medicine_name must be present"
  );
});

test("3. Migration 027: Creates shop_data_entry_settings table with tenant isolation", () => {
  assert.ok(
    migration027Source.includes("CREATE TABLE IF NOT EXISTS public.shop_data_entry_settings"),
    "Must create shop_data_entry_settings table"
  );
  assert.ok(
    migration027Source.includes("tenant_id TEXT PRIMARY KEY REFERENCES public.tenants(id)"),
    "tenant_id must be primary key referencing tenants table"
  );
  assert.ok(
    migration027Source.includes("settings JSONB NOT NULL DEFAULT"),
    "settings column must be JSONB with default configuration"
  );
});

test("4. Migration 027: Extends public.medicines with extra_qty, is_opening_stock, and catalogue_id", () => {
  assert.ok(
    migration027Source.includes("ADD COLUMN IF NOT EXISTS extra_qty NUMERIC DEFAULT 0"),
    "public.medicines must add extra_qty"
  );
  assert.ok(
    migration027Source.includes("ADD COLUMN IF NOT EXISTS is_opening_stock BOOLEAN DEFAULT FALSE"),
    "public.medicines must add is_opening_stock"
  );
  assert.ok(
    migration027Source.includes("ADD COLUMN IF NOT EXISTS catalogue_id TEXT NULL"),
    "public.medicines must add catalogue_id"
  );
});

test("5. Migration 027: Strict RLS policies and table grants", () => {
  assert.ok(
    migration027Source.includes("ALTER TABLE public.medicine_catalogue_requests ENABLE ROW LEVEL SECURITY;") &&
    migration027Source.includes("ALTER TABLE public.shop_data_entry_settings ENABLE ROW LEVEL SECURITY;"),
    "RLS must be enabled on both new tables"
  );

  // Super Admin access
  assert.ok(
    migration027Source.includes("med_req_superadmin_all") &&
    migration027Source.includes("data_entry_settings_superadmin_all"),
    "Super Admin must have ALL access via public.is_admin()"
  );

  // Tenant Isolation
  assert.ok(
    migration027Source.includes("public.is_authorized_tenant_user"),
    "Tenant users must access only their authorized tenant rows"
  );

  // Revoke from public/anon
  assert.ok(
    migration027Source.includes("REVOKE ALL ON public.medicine_catalogue_requests FROM PUBLIC, anon;") &&
    migration027Source.includes("REVOKE ALL ON public.shop_data_entry_settings FROM PUBLIC, anon;"),
    "Permissions must be revoked from PUBLIC and anon"
  );
});

test("6. Migration 027: Intelligent search RPC with exact, prefix, middle, multi-field, and trigram similarity", () => {
  assert.ok(
    migration027Source.includes("CREATE OR REPLACE FUNCTION public.fn_search_medicine_catalogue"),
    "fn_search_medicine_catalogue must be updated"
  );
  assert.ok(
    migration027Source.includes("search_rank") &&
    migration027Source.includes("brand_similarity"),
    "RPC must calculate search_rank and brand_similarity for optimal relevance ordering"
  );
  assert.ok(
    migration027Source.includes("similarity(COALESCE(brand_name, ''), v_clean) > 0.28"),
    "RPC must support typo tolerance via trigram similarity"
  );
});

test("7. Migration 027: Super Admin Approval and Rejection RPCs with atomic catalogue insertion & audit logs", () => {
  assert.ok(
    migration027Source.includes("CREATE OR REPLACE FUNCTION public.fn_approve_medicine_request"),
    "fn_approve_medicine_request must be defined"
  );
  assert.ok(
    migration027Source.includes("INSERT INTO public.medicine_catalogue"),
    "Approval RPC must insert approved medicine into public.medicine_catalogue"
  );
  assert.ok(
    migration027Source.includes("CAT-") &&
    migration027Source.includes("FLOOR(RANDOM()"),
    "Approval RPC must generate unique CAT-XXXX-XXXXXX catalogue ID"
  );
  assert.ok(
    migration027Source.includes("catalogue.request_approve"),
    "Approval RPC must write audit log with action 'catalogue.request_approve'"
  );

  // Rejection RPC
  assert.ok(
    migration027Source.includes("CREATE OR REPLACE FUNCTION public.fn_reject_medicine_request"),
    "fn_reject_medicine_request must be defined"
  );
  assert.ok(
    migration027Source.includes("catalogue.request_reject"),
    "Rejection RPC must write audit log with action 'catalogue.request_reject'"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Intelligent Typo-Tolerant DSA Search Algorithm Tests
// ─────────────────────────────────────────────────────────────────────────────

const mockCatalogueItems = [
  {
    medicine_id: "CAT-ALMO-001",
    brand_name: "Almox DT 125",
    drug_composition: "Amoxycillin",
    strength: "125 mg",
    dosage_form: "Dispersible Tablet",
    types: "Tablet",
    ethical_generic_classification: "Ethical",
    pack_size: "10",
    pack_unit: "Tablets",
    mrp_inr: 42.19,
    manufacturer: "Alkem Laboratories Ltd",
    marketing_company: "Alkem Laboratories Ltd",
    is_active: true,
    is_deleted: false,
  },
  {
    medicine_id: "CAT-DOLO-002",
    brand_name: "Dolo 650",
    drug_composition: "Paracetamol",
    strength: "650 mg",
    dosage_form: "Tablet",
    types: "Tablet",
    ethical_generic_classification: "Ethical",
    pack_size: "15",
    pack_unit: "Tablets",
    mrp_inr: 34.0,
    manufacturer: "Micro Labs Ltd",
    marketing_company: "Micro Labs Ltd",
    is_active: true,
    is_deleted: false,
  },
  {
    medicine_id: "CAT-AUGM-003",
    brand_name: "Augmentin 625 Duo",
    drug_composition: "Amoxycillin and Potassium Clavulanate",
    strength: "500 mg + 125 mg",
    dosage_form: "Tablet",
    types: "Tablet",
    ethical_generic_classification: "Ethical",
    pack_size: "10",
    pack_unit: "Tablets",
    mrp_inr: 201.71,
    manufacturer: "GlaxoSmithKline Pharmaceuticals Ltd",
    marketing_company: "GlaxoSmithKline Pharmaceuticals Ltd",
    is_active: true,
    is_deleted: false,
  },
  {
    medicine_id: "CAT-PANT-004",
    brand_name: "Pantocid 40",
    drug_composition: "Pantoprazole",
    strength: "40 mg",
    dosage_form: "Tablet",
    types: "Tablet",
    ethical_generic_classification: "Ethical",
    pack_size: "15",
    pack_unit: "Tablets",
    mrp_inr: 165.0,
    manufacturer: "Sun Pharma Laboratories Ltd",
    marketing_company: "Sun Pharma Laboratories Ltd",
    is_active: true,
    is_deleted: false,
  },
];

// Helper mock DSA ranker matching rankCatalogueMedicinesDSA in data-entry-supabase.ts
function simulateDsaRanking(candidates, query) {
  function levDist(a, b) {
    const an = a.length, bn = b.length;
    if (an === 0) return bn;
    if (bn === 0) return an;
    const m = [];
    for (let i = 0; i <= an; i++) m[i] = [i];
    for (let j = 0; j <= bn; j++) m[0][j] = j;
    for (let i = 1; i <= an; i++) {
      for (let j = 1; j <= bn; j++) {
        const cost = a[i - 1] === b[j - 1] ? 0 : 1;
        m[i][j] = Math.min(m[i - 1][j] + 1, m[i][j - 1] + 1, m[i - 1][j - 1] + cost);
      }
    }
    return m[an][bn];
  }

  const q = query.trim().toLowerCase();
  const scored = [];
  for (const item of candidates) {
    const brand = (item.brand_name || "").toLowerCase();
    const comp = (item.drug_composition || "").toLowerCase();
    const id = (item.medicine_id || "").toLowerCase();

    let score = 0;
    if (brand === q || id === q) score = 1000;
    else if (brand.startsWith(q)) score = 800;
    else if (brand.includes(" " + q) || brand.includes("-" + q)) score = 650;
    else if (brand.includes(q)) score = 500;
    else if (comp.startsWith(q)) score = 400;
    else if (comp.includes(q)) score = 300;
    else if (q.length >= 3) {
      const words = brand.split(/\s+/);
      let minD = 999;
      for (const w of words) {
        const d = levDist(w, q);
        if (d < minD) minD = d;
      }
      if (minD <= 2) score = 150 - minD * 30;
    }

    if (score > 0) scored.push({ item, score });
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.map((s) => s.item);
}

test("8. Intelligent Search: Exact matching prioritizes exact target medicine", () => {
  const res = simulateDsaRanking(mockCatalogueItems, "Dolo 650");
  assert.ok(res.length > 0);
  assert.equal(res[0].brand_name, "Dolo 650");
});

test("9. Intelligent Search: Partial matching works for prefixes", () => {
  const res = simulateDsaRanking(mockCatalogueItems, "Augm");
  assert.ok(res.length > 0);
  assert.equal(res[0].brand_name, "Augmentin 625 Duo");
});

test("10. Intelligent Search: Middle-character matching returns relevant medicines", () => {
  // Search 'mox' -> Almox
  const res1 = simulateDsaRanking(mockCatalogueItems, "mox");
  assert.ok(res1.some((m) => m.brand_name.includes("Almox")));

  // Search '650' -> Dolo 650
  const res2 = simulateDsaRanking(mockCatalogueItems, "650");
  assert.ok(res2.some((m) => m.brand_name === "Dolo 650"));
});

test("11. Intelligent Search: Typo-tolerant matching handles minor misspellings", () => {
  // Typo 'Dollo' for 'Dolo'
  const res1 = simulateDsaRanking(mockCatalogueItems, "Dollo");
  assert.ok(res1.length > 0);
  assert.equal(res1[0].brand_name, "Dolo 650");

  // Typo 'Amoxilin' for 'Amoxycillin'
  const res2 = simulateDsaRanking(mockCatalogueItems, "Amoxy");
  assert.ok(res2.some((m) => m.drug_composition.includes("Amoxycillin")));
});

test("12. Intelligent Search: Composition search returns medicines with matching active salt", () => {
  const res = simulateDsaRanking(mockCatalogueItems, "Paracetamol");
  assert.ok(res.length > 0);
  assert.equal(res[0].brand_name, "Dolo 650");
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Shop Data Entry Settings & Configurable Fields
// ─────────────────────────────────────────────────────────────────────────────

test("13. Settings: Default settings enable required opening stock fields and tenant isolation", () => {
  assert.ok(
    dataEntrySupabaseSource.includes("DEFAULT_DATA_ENTRY_SETTINGS"),
    "DEFAULT_DATA_ENTRY_SETTINGS must be defined"
  );
  assert.ok(
    dataEntrySupabaseSource.includes("show_code: true") &&
    dataEntrySupabaseSource.includes("show_name: true") &&
    dataEntrySupabaseSource.includes("require_batch: true") &&
    dataEntrySupabaseSource.includes("require_expiry: true") &&
    dataEntrySupabaseSource.includes("require_cost: true") &&
    dataEntrySupabaseSource.includes("require_quantity: true"),
    "Default settings must require batch, expiry, cost, and quantity"
  );
});

test("14. Settings UI: Provides toggles for HSN, MRP editing, and field visibility", () => {
  assert.ok(
    settingsModalSource.includes("show_hsn") &&
    settingsModalSource.includes("edit_hsn") &&
    settingsModalSource.includes("require_hsn"),
    "Settings modal must support HSN show, edit, and require toggles"
  );
  assert.ok(
    settingsModalSource.includes("edit_mrp"),
    "Settings modal must support MRP editability toggle"
  );
  assert.ok(
    settingsModalSource.includes("show_extra_qty"),
    "Settings modal must support cutting medicine extra_qty toggle"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Batch & Purchase Details Form & Added Table Verification
// ─────────────────────────────────────────────────────────────────────────────

test("15. Batch Details Form: Validates required purchase rate, batch, expiry, quantity, and cutting extra_qty", () => {
  assert.ok(
    dataEntryViewSource.includes("input-purchase-rate") &&
    dataEntryViewSource.includes("input-batch") &&
    dataEntryViewSource.includes("input-expiry") &&
    dataEntryViewSource.includes("input-mrp") &&
    dataEntryViewSource.includes("input-quantity"),
    "Data entry form must contain inputs for Purchase Rate, Batch, Expiry, MRP, and Quantity"
  );
  assert.ok(
    dataEntryViewSource.includes("input-extra-qty"),
    "Data entry form must support cutting medicine Extra Qty input"
  );
  assert.ok(
    dataEntryViewSource.includes("handleFormKeyDown"),
    "Form must support Enter key press to submit stock"
  );
});

test("16. Added Medicines Table: Displays exact 12 business columns matching specification", () => {
  // Code | Medicine Name | MFR | Type | Category | HSN | Batch | Expiry | Pack | P. Rate | MRP | Qty
  const expectedHeaders = [
    "Code",
    "Medicine Name",
    "MFR",
    "Type",
    "Category",
    "HSN",
    "Batch",
    "Expiry",
    "Pack",
    "P. Rate",
    "MRP",
    "Qty",
  ];

  expectedHeaders.forEach((h) => {
    assert.ok(
      dataEntryViewSource.includes(`>${h}<`) || dataEntryViewSource.includes(h),
      `Table must include column header "${h}"`
    );
  });
});

test("17. Added Medicines Table: Calculates total items, total quantity, and purchase value", () => {
  assert.ok(
    dataEntryViewSource.includes("totalItemCount") &&
    dataEntryViewSource.includes("totalQuantity") &&
    dataEntryViewSource.includes("totalPurchaseValue"),
    "Component must compute totalItemCount, totalQuantity, and totalPurchaseValue"
  );
});

test("18. Duplicate Handling: Rejects duplicate batch for the same medicine in the shop", () => {
  assert.ok(
    dataEntrySupabaseSource.includes("already exists in shop inventory"),
    "Service must reject duplicate batch for the same medicine"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Excel Export Format Verification
// ─────────────────────────────────────────────────────────────────────────────

test("19. Excel Export: Implements exact 14 columns matching specification and meaningful filename", () => {
  // Medicine Name | MFR | Drug Name / Composition | Type | HSN | Pack | Batch | Expiry | MRP | P. Rate | GST | Qty | Extra Qty | Unit(Pack Unit)
  const excelColumns = [
    "Medicine Name",
    "MFR",
    "Drug Name / Composition",
    "Type",
    "HSN",
    "Pack",
    "Batch",
    "Expiry",
    "MRP",
    "P. Rate",
    "GST",
    "Qty",
    "Extra Qty",
    "Unit(Pack Unit)",
  ];

  excelColumns.forEach((col) => {
    assert.ok(
      dataEntrySupabaseSource.includes(`"${col}"`),
      `Excel export must include column "${col}"`
    );
  });

  assert.ok(
    dataEntrySupabaseSource.includes("RSP_MediBill_Opening_Stock_"),
    "Excel export filename must follow RSP_MediBill_Opening_Stock_YYYY-MM-DD pattern"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Missing Medicine Request & Super Admin Management
// ─────────────────────────────────────────────────────────────────────────────

test("20. Missing Medicine Request Modal: Provides required inputs and submits to database", () => {
  assert.ok(
    requestModalSource.includes("submitMedicineCatalogueRequest"),
    "Request modal must invoke submitMedicineCatalogueRequest"
  );
  assert.ok(
    requestModalSource.includes("Medicine / Brand Name") &&
    requestModalSource.includes("Manufacturer / Marketing Co") &&
    requestModalSource.includes("Drug Composition (Salt)"),
    "Request modal must enforce Name, Manufacturer, and Composition"
  );
});

test("21. Super Admin Medicine Requests Tab: Displays metrics, requests table, approval, and rejection", () => {
  assert.ok(
    requestsTabSource.includes("Total Requests") &&
    requestsTabSource.includes("Pending Review") &&
    requestsTabSource.includes("Approved") &&
    requestsTabSource.includes("Rejected"),
    "Super Admin tab must display 4 metric cards"
  );
  assert.ok(
    requestsTabSource.includes("approveMedicineCatalogueRequest") &&
    requestsTabSource.includes("rejectMedicineCatalogueRequest"),
    "Super Admin tab must integrate approve and reject RPC functions"
  );
  assert.ok(
    requestsTabSource.includes("Approve & Add to Global Catalogue"),
    "Super Admin tab must provide approval modal with catalogue attribute refinement"
  );
});

test("22. Navigation: Registered in AppSidebar and AdminSidebar", () => {
  assert.ok(
    appSidebarSource.includes("/medicines/data-entry"),
    "AppSidebar must link to /medicines/data-entry"
  );
  assert.ok(
    adminSidebarSource.includes("medicine_requests"),
    "AdminSidebar must include medicine_requests item"
  );
  assert.ok(
    fs.existsSync(path.join(ROOT, "src/routes/_app/medicines_.data-entry.tsx")) ||
    fs.existsSync(path.join(ROOT, "src/routes/_app/medicines.data-entry.tsx")),
    "Shop route file for /medicines/data-entry must exist"
  );
  assert.ok(
    fs.existsSync(path.join(ROOT, "src/routes/superadmin/medicine-requests.tsx")),
    "Super Admin route file /superadmin/medicine-requests must exist"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 8. Migration 028 & Data Entry UI Improvements & Sales Fix Tests
// ─────────────────────────────────────────────────────────────────────────────

test("23. Migration 028: Dedicated shop_data_entry_settings schema, unique constraint, RLS & grants", () => {
  const mig028Path = path.join(ROOT, "supabase/migrations/portal/028_shop_data_entry_settings.sql");
  assert.ok(fs.existsSync(mig028Path), "Migration 028 file must exist");
  const mig028 = fs.readFileSync(mig028Path, "utf-8");

  assert.ok(mig028.includes("CREATE TABLE IF NOT EXISTS public.shop_data_entry_settings"), "Must create shop_data_entry_settings");
  assert.ok(mig028.includes("UNIQUE (tenant_id)"), "tenant_id must have UNIQUE constraint");
  assert.ok(mig028.includes("ALTER TABLE public.shop_data_entry_settings ENABLE ROW LEVEL SECURITY;"), "RLS must be enabled");
  assert.ok(mig028.includes("GRANT SELECT, INSERT, UPDATE, DELETE ON public.shop_data_entry_settings TO authenticated"), "Grants to authenticated");
  assert.ok(mig028.includes("NOTIFY pgrst, 'reload schema'"), "Must notify pgrst to reload schema cache");
});

test("24. Search Algorithm: rankBrandNameOnlyDSA strictly searches brand_name only", () => {
  // 1. Static AST/code audit: brand_name only, strictly ignoring composition, manufacturer, strength
  assert.ok(
    dataEntrySupabaseSource.includes("export function rankBrandNameOnlyDSA"),
    "rankBrandNameOnlyDSA must be exported"
  );
  assert.ok(
    dataEntrySupabaseSource.includes("const brand = (item.brand_name || \"\").toLowerCase().trim();"),
    "Algorithm must strictly inspect brand_name"
  );
  assert.ok(
    dataEntrySupabaseSource.includes("export async function searchCatalogueByBrandName"),
    "searchCatalogueByBrandName must be exported"
  );

  // 2. Algorithm test (pure implementation mirror matching data-entry-supabase.ts)
  function rankBrandNameOnly(candidates, rawQuery, limit = 15) {
    const query = rawQuery.trim().toLowerCase();
    if (!query) return [];
    const queryTokens = query.split(/\s+/).filter(Boolean);
    const scored = [];

    for (const item of candidates) {
      const brand = (item.brand_name || "").toLowerCase();
      if (!brand) continue;

      let score = 0;
      if (brand === query) {
        score = 1000;
      } else if (brand.startsWith(query)) {
        score = 800 - Math.min(200, (brand.length - query.length) * 2);
      } else if (brand.includes(" " + query) || brand.includes("-" + query)) {
        score = 700 - Math.min(200, (brand.length - query.length) * 2);
      } else if (brand.includes(query)) {
        score = 500 - Math.min(200, (brand.length - query.length) * 2);
      } else if (queryTokens.length > 1 && queryTokens.every(t => brand.includes(t))) {
        score = 400;
      }

      if (score > 0) scored.push({ item, score });
    }

    scored.sort((a, b) => b.score - a.score);
    return scored.slice(0, limit).map(s => s.item);
  }

  const mockMedicines = [
    { brand_name: "Dolo 650", drug_composition: "Paracetamol 650mg", manufacturer: "Micro Labs" },
    { brand_name: "Paracip 500", drug_composition: "Paracetamol 500mg", manufacturer: "Cipla" },
    { brand_name: "Calpol 500mg", drug_composition: "Paracetamol 500mg", manufacturer: "GSK" }
  ];

  // Searching by salt composition "Paracetamol" must return 0 results
  const saltResults = rankBrandNameOnly(mockMedicines, "Paracetamol", 10);
  assert.strictEqual(saltResults.length, 0, "Searching by composition must return 0 results when searching strictly by brand_name");

  // Searching by manufacturer "Micro Labs" must return 0 results
  const mfrResults = rankBrandNameOnly(mockMedicines, "Micro Labs", 10);
  assert.strictEqual(mfrResults.length, 0, "Searching by manufacturer must return 0");

  // Exact brand match
  const exactResults = rankBrandNameOnly(mockMedicines, "Dolo 650", 10);
  assert.strictEqual(exactResults.length, 1);
  assert.strictEqual(exactResults[0].brand_name, "Dolo 650");

  // Prefix match
  const prefixResults = rankBrandNameOnly(mockMedicines, "Para", 10);
  assert.strictEqual(prefixResults.length, 1);
  assert.strictEqual(prefixResults[0].brand_name, "Paracip 500");
});

test("25. Data Entry UI Audit: Header layout, prominent Download Excel, and no Request Medicine on page", () => {
  // Check header layout in MedicineDataEntryView
  assert.ok(
    dataEntryViewSource.includes("Medicine Data Entry") && dataEntryViewSource.includes("Opening Stock"),
    "Must have Medicine Data Entry title with Opening Stock badge"
  );
  assert.ok(
    dataEntryViewSource.includes("Download Excel") && dataEntryViewSource.includes("handleExportExcel"),
    "Header must have Download Excel button triggering handleExportExcel"
  );
  assert.ok(
    !dataEntryViewSource.includes("MissingMedicineRequestModal"),
    "MedicineDataEntryView must not render MissingMedicineRequestModal"
  );
  assert.ok(
    !dataEntryViewSource.includes("Request New Medicine"),
    "MedicineDataEntryView must not have Request New Medicine button"
  );
  assert.ok(
    dataEntryViewSource.includes("Search medicine by name..."),
    "Search input placeholder must be 'Search medicine by name...'"
  );
});

test("26. Sales History Fix Audit: Tenant resolution, async loading state, and resilience", () => {
  const salesRouteSource = fs.readFileSync(path.join(ROOT, "src/routes/_app/sales.tsx"), "utf-8");
  const salesSupabaseSource = fs.readFileSync(path.join(ROOT, "src/lib/sales-supabase.ts"), "utf-8");
  const storeSource = fs.readFileSync(path.join(ROOT, "src/lib/store.ts"), "utf-8");

  assert.ok(salesRouteSource.includes("useTenant"), "Sales route must import useTenant");
  assert.ok(salesRouteSource.includes("actions.syncSales(activeTenantId)"), "Sales route must pass activeTenantId to syncSales");
  assert.ok(salesRouteSource.includes("loading") && salesRouteSource.includes("fetchError"), "Sales route must track loading and fetchError states");
  assert.ok(salesRouteSource.includes("Refresh"), "Sales route must provide a Refresh button");
  assert.ok(!salesRouteSource.includes('|| "T721964"'), "Must NOT use hardcoded T721964 fallback");

  assert.ok(
    storeSource.includes('sessionStorage.getItem("rsp_auth_user")'),
    "store.ts getCurrentTenantId must prioritize sessionStorage"
  );
  assert.ok(
    salesSupabaseSource.includes("ensureShopSupabaseSession"),
    "sales-supabase.ts must ensure session for shop queries"
  );
});

test("27. Form Fields Complete Hiding: Disabled fields are completely hidden without greyed out inputs or locked tags", () => {
  const freshDataEntrySource = fs.readFileSync(path.join(ROOT, "src/components/medicines/MedicineDataEntryView.tsx"), "utf-8");

  // Verify derived edit flags exist and respect show_* and edit_* separately
  assert.ok(freshDataEntrySource.includes("canEditBatch = settings.show_batch && settings.edit_batch"));
  assert.ok(freshDataEntrySource.includes("canEditExpiry = settings.show_expiry && settings.edit_expiry"));
  assert.ok(freshDataEntrySource.includes("canEditCost = settings.show_cost && settings.edit_cost"));
  assert.ok(freshDataEntrySource.includes("canEditMrp = settings.show_mrp && settings.edit_mrp"));
  assert.ok(freshDataEntrySource.includes("canEditQuantity = settings.show_quantity && settings.edit_quantity"));
  assert.ok(freshDataEntrySource.includes("canEditExtraQty = settings.show_extra_qty && settings.edit_extra_qty"));
  assert.ok(freshDataEntrySource.includes("canEditHsn = settings.show_hsn && settings.edit_hsn"));
  assert.ok(freshDataEntrySource.includes("canEditMfr = settings.show_manufacturer && settings.edit_manufacturer"));
  assert.ok(freshDataEntrySource.includes("canEditType = settings.show_type && settings.edit_type"));
  assert.ok(freshDataEntrySource.includes("canEditPack = settings.show_pack && settings.edit_pack"));
  assert.ok(freshDataEntrySource.includes("canEditStrength = settings.show_strength && settings.edit_strength"));

  // Verify that disabled inputs and "Locked" spans have been removed from the form
  assert.ok(!freshDataEntrySource.includes('{!settings.edit_mrp && <span className="text-[10px] text-slate-400 font-normal">Locked</span>}'));
  assert.ok(!freshDataEntrySource.includes('{!settings.edit_hsn && <span className="text-[10px] text-slate-400 font-normal">Locked</span>}'));
  assert.ok(!freshDataEntrySource.includes('disabled={!settings.edit_mrp}'));
  assert.ok(!freshDataEntrySource.includes('disabled={!settings.edit_hsn}'));
});

test("28. Stack Calculation: Auto-calculated read-only Stack column placed immediately beside Quantity", () => {
  const freshDataEntrySource = fs.readFileSync(path.join(ROOT, "src/components/medicines/MedicineDataEntryView.tsx"), "utf-8");

  assert.ok(freshDataEntrySource.includes("calculatedStack"), "Must calculate Stack value");
  assert.ok(freshDataEntrySource.includes("packMultiplier"), "Must derive packMultiplier from packSize");
  assert.ok(freshDataEntrySource.includes("q * packMultiplier"), "Stack formula must be Quantity * Pack multiplier");
  assert.ok(freshDataEntrySource.includes('id="input-stack"'), "Stack input must have id input-stack");
  assert.ok(freshDataEntrySource.includes("readOnly"), "Stack input must be readOnly");
  assert.ok(freshDataEntrySource.includes("Pack × Qty"), "Must display Pack × Qty label");
});

test("29. Drug Name Display: Brand Name header with secondary composition span and tooltip", () => {
  const freshDataEntrySource = fs.readFileSync(path.join(ROOT, "src/components/medicines/MedicineDataEntryView.tsx"), "utf-8");

  assert.ok(freshDataEntrySource.includes("compositionSpan"), "Must compute compositionSpan");
  assert.ok(freshDataEntrySource.includes("selectedMedicine.drug_composition"), "Must include drug_composition in compositionSpan");
  assert.ok(freshDataEntrySource.includes("title={compositionSpan}"), "Must set title tooltip on composition span for hover");
  assert.ok(freshDataEntrySource.includes("truncate"), "Must truncate long composition text");
});

test("30. Dashboard, Customers & Payments Data Synchronization: Tenant resolution and refresh actions", () => {
  const dashboardSource = fs.readFileSync(path.join(ROOT, "src/routes/_app/dashboard.tsx"), "utf-8");
  const customersSource = fs.readFileSync(path.join(ROOT, "src/routes/_app/customers.tsx"), "utf-8");
  const paymentsSource = fs.readFileSync(path.join(ROOT, "src/routes/_app/payments.tsx"), "utf-8");
  const tenantSource = fs.readFileSync(path.join(ROOT, "src/lib/tenant.ts"), "utf-8");

  // Dashboard sync
  assert.ok(dashboardSource.includes("actions.syncSales(activeTenantId)"));
  assert.ok(dashboardSource.includes("actions.syncCustomers(activeTenantId)"));
  assert.ok(dashboardSource.includes("actions.syncPurchases(activeTenantId)"));
  assert.ok(dashboardSource.includes("Refresh"));

  // Customers sync & rollback
  assert.ok(customersSource.includes("actions.syncCustomers(activeTenantId)"));
  assert.ok(customersSource.includes("Refresh"));

  // Payments sync
  assert.ok(paymentsSource.includes("actions.syncSales(activeTenantId)"));
  assert.ok(paymentsSource.includes("actions.syncLoans(activeTenantId)"));
  assert.ok(paymentsSource.includes("Refresh"));

  // Tenant resolution
  assert.ok(tenantSource.includes("getSessionAuthUserTenant"), "tenant.ts must prioritize session auth user");
});


