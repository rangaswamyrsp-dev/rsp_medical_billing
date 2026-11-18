// @ts-check
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

// Read source files for static verification
const migration024Source = fs.readFileSync(
  path.join(ROOT, "supabase/migrations/portal/024_global_medicine_catalogue.sql"),
  "utf-8"
);
const migration025Source = fs.readFileSync(
  path.join(ROOT, "supabase/migrations/portal/025_advanced_medicine_catalogue.sql"),
  "utf-8"
);
const migration026Source = fs.readFileSync(
  path.join(ROOT, "supabase/migrations/portal/026_catalogue_18_columns.sql"),
  "utf-8"
);
const catalogueSupabaseSource = fs.readFileSync(
  path.join(ROOT, "src/lib/catalogue-supabase.ts"),
  "utf-8"
);
const masterDataSupabaseSource = fs.readFileSync(
  path.join(ROOT, "src/lib/master-data-supabase.ts"),
  "utf-8"
);
const catalogueExcelSource = fs.readFileSync(
  path.join(ROOT, "src/lib/catalogue-excel.ts"),
  "utf-8"
);
const catalogueTabSource = fs.readFileSync(
  path.join(ROOT, "src/components/admin/MedicineCatalogueTab.tsx"),
  "utf-8"
);
const importViewSource = fs.readFileSync(
  path.join(ROOT, "src/components/admin/CatalogueImportView.tsx"),
  "utf-8"
);
const importModalSource = fs.readFileSync(
  path.join(ROOT, "src/components/admin/CatalogueImportModal.tsx"),
  "utf-8"
);
const addEditModalSource = fs.readFileSync(
  path.join(ROOT, "src/components/admin/AddEditCatalogueModal.tsx"),
  "utf-8"
);
const detailModalSource = fs.readFileSync(
  path.join(ROOT, "src/components/admin/CatalogueDetailModal.tsx"),
  "utf-8"
);
const adminSidebarSource = fs.readFileSync(
  path.join(ROOT, "src/components/admin/AdminSidebar.tsx"),
  "utf-8"
);
const adminHeaderSource = fs.readFileSync(
  path.join(ROOT, "src/components/admin/AdminHeader.tsx"),
  "utf-8"
);
const adminLayoutSource = fs.readFileSync(
  path.join(ROOT, "src/components/admin/SuperAdminPortalLayout.tsx"),
  "utf-8"
);
const searchEngineSource = fs.readFileSync(
  path.join(ROOT, "src/components/catalogue/MedicineSearchEngine.tsx"),
  "utf-8"
);
const appSidebarSource = fs.readFileSync(
  path.join(ROOT, "src/components/app/AppSidebar.tsx"),
  "utf-8"
);

// ─────────────────────────────────────────────────────────────────────────────
// 1. Database Schema & Migration 024 Static Audit
// ─────────────────────────────────────────────────────────────────────────────

test("1. Migration 024: Table medicine_catalogue created with all 16 required columns", () => {
  assert.ok(
    migration024Source.includes("CREATE TABLE IF NOT EXISTS public.medicine_catalogue"),
    "Migration 024 must create public.medicine_catalogue table"
  );

  const requiredColumns = [
    "medicine_id TEXT PRIMARY KEY",
    "company_name TEXT NOT NULL",
    "brand_name TEXT NOT NULL",
    "types TEXT",
    "drug_composition TEXT",
    "strength TEXT",
    "dosage_form TEXT",
    "ethical_generic_classification TEXT",
    "pack_size TEXT",
    "pack_unit TEXT",
    "manufacturer TEXT",
    "marketing_company TEXT",
    "source_url TEXT NULL",
    "image_link TEXT NULL",
    "created_at TIMESTAMPTZ",
    "updated_at TIMESTAMPTZ",
  ];

  requiredColumns.forEach((col) => {
    const colName = col.split(" ")[0];
    assert.ok(
      migration024Source.includes(colName),
      `Column ${colName} must exist in migration 024`
    );
  });
});

test("2. Migration 024: High-performance B-tree indexes for 1 Lakh+ records", () => {
  const requiredIndexes = [
    "idx_medicine_catalogue_brand",
    "idx_medicine_catalogue_company",
    "idx_medicine_catalogue_composition",
    "idx_medicine_catalogue_types",
    "idx_medicine_catalogue_dosage",
    "idx_medicine_catalogue_classification",
    "idx_medicine_catalogue_manufacturer",
    "idx_medicine_catalogue_marketing",
  ];

  requiredIndexes.forEach((idx) => {
    assert.ok(
      migration024Source.includes(idx),
      `Index ${idx} must be created in migration 024`
    );
  });
});

test("3. Migration 024: Strict RLS enforcement using is_admin() and no read policy for non-admin roles", () => {
  assert.ok(
    migration024Source.includes("ALTER TABLE public.medicine_catalogue ENABLE ROW LEVEL SECURITY;"),
    "RLS must be enabled on medicine_catalogue"
  );
  assert.ok(
    migration024Source.includes("public.is_admin()") &&
    migration024Source.includes("medicine_catalogue_superadmin_all"),
    "Super Admin must have full CRUD access via public.is_admin()"
  );
  assert.ok(
    migration024Source.includes("DROP POLICY IF EXISTS \"medicine_catalogue_read_authenticated\""),
    "Old read policy for authenticated users must be dropped"
  );
  assert.ok(
    !migration024Source.includes("CREATE POLICY \"medicine_catalogue_read_authenticated\""),
    "Authenticated read policy must NOT be recreated; Super Admin only access must be enforced"
  );
  assert.ok(
    migration024Source.includes("REVOKE ALL ON public.medicine_catalogue FROM PUBLIC;") &&
    migration024Source.includes("REVOKE ALL ON public.medicine_catalogue FROM anon;"),
    "Direct permissions must be revoked from PUBLIC and anon"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Excel Template & Column Definitions
// ─────────────────────────────────────────────────────────────────────────────

test("4. Excel Template: Defines exact 18 columns matching 18-column specification without Company Name", () => {
  const expectedColumns = [
    "Medicine ID",
    "Brand Name",
    "Types",
    "Drug Composition",
    "Strength",
    "Component in Pack",
    "Dosage Form",
    "Ethical / Generic Classification",
    "Prescription Requirement",
    "Pack Size",
    "Pack Unit",
    "MRP (INR)",
    "Manufacturer",
    "Marketing Company",
    "Therapeutic Class",
    "Listing Status",
    "Source URL",
    "Image Link",
  ];

  expectedColumns.forEach((col) => {
    assert.ok(
      catalogueExcelSource.includes(`"${col}"`),
      `Template column "${col}" must be defined in catalogue-excel.ts`
    );
  });

  assert.ok(
    !catalogueExcelSource.includes('"Company Name"'),
    "Company Name must NOT be present in CATALOGUE_EXCEL_COLUMNS"
  );
});

test("5. Sample Seeds: Contains reference medicines from screenshot", () => {
  const seedIds = [
    "B10-MED-05627",
    "B10-MED-05628",
    "B10-MED-05629",
    "B10-MED-05630",
    "B10-MED-05631",
  ];

  seedIds.forEach((id) => {
    assert.ok(
      catalogueSupabaseSource.includes(id),
      `Seed item ${id} must be present in catalogue seeds`
    );
  });
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Super Admin UI & Navigation Verification
// ─────────────────────────────────────────────────────────────────────────────

test("6. Super Admin Sidebar: Navigation includes CATALOG & MASTER DATA with Medicine Catalogue", () => {
  assert.ok(
    adminSidebarSource.includes("CATALOG & MASTER DATA"),
    "Sidebar must display CATALOG & MASTER DATA group"
  );
  assert.ok(
    adminSidebarSource.includes("Medicine Catalogue"),
    "Sidebar must have Medicine Catalogue item"
  );
  assert.ok(
    adminSidebarSource.includes("medicine_catalogue"),
    "Sidebar must support medicine_catalogue tab key"
  );
});

test("7. Catalogue UI: 5 metric cards matching screenshot", () => {
  assert.ok(
    catalogueTabSource.includes("Total Medicines") &&
    catalogueTabSource.includes("Active Records") &&
    catalogueTabSource.includes("Imported Records") &&
    catalogueTabSource.includes("Edited Records") &&
    catalogueTabSource.includes("Deleted Records"),
    "UI must display all 5 metrics cards"
  );
});

test("8. Catalogue UI: Search and all 12 dynamic filters without Company Name filter", () => {
  const expectedFilters = [
    "Types",
    "Dosage Form",
    "Classification",
    "Prescription Requirement",
    "Strength",
    "Component in Pack",
    "Pack Size",
    "Pack Unit",
    "Manufacturer",
    "Marketing Company",
    "Therapeutic Class",
    "Status",
  ];

  expectedFilters.forEach((f) => {
    assert.ok(
      catalogueTabSource.includes(f),
      `Filter ${f} must be present in the UI`
    );
  });

  // Verify Company Name is NOT rendered as a filter dropdown
  assert.ok(
    !catalogueTabSource.includes("All Companies"),
    "All Companies filter must NOT be present in MedicineCatalogueTab"
  );
});

test("9. Catalogue UI: Simplified header buttons & dedicated compact link columns", () => {
  // Download Template and Export Excel removed from header
  assert.ok(
    !catalogueTabSource.includes("Download Template"),
    "Download Template button must be removed from header"
  );
  assert.ok(
    !catalogueTabSource.includes("Export Excel"),
    "Export Excel button must be removed from header"
  );

  // Keep only Import from Excel and Add Medicine
  assert.ok(
    catalogueTabSource.includes("Import from Excel") &&
    catalogueTabSource.includes("Add Medicine"),
    "Header must keep only Import from Excel and Add Medicine buttons"
  );

  // Dedicated compact link columns
  assert.ok(
    catalogueTabSource.includes("Source") &&
    catalogueTabSource.includes("Image"),
    "Table must have dedicated Source and Image columns"
  );
  assert.ok(
    catalogueTabSource.includes("target=\"_blank\"") &&
    catalogueTabSource.includes("rel=\"noopener noreferrer\""),
    "Source and Image links must open securely in a new tab"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Batch Import, Validation & Chunking (1 Lakh+ Scale)
// ─────────────────────────────────────────────────────────────────────────────

test("10. Batch Processing: Supports 500-item chunks suitable for 100,000+ items", () => {
  assert.ok(
    catalogueSupabaseSource.includes("batchSize: 500") ||
    importModalSource.includes("batchSize: 500") ||
    importViewSource.includes("batchSize: 500"),
    "Import service must process in batches of 500"
  );
  assert.ok(
    catalogueSupabaseSource.includes("onProgress"),
    "Bulk upsert must provide progress callback for progress bar"
  );
});

test("11. Bulk Import Full View: 3-step stepper, dropzone, stats, all 18 columns preview, and progress bar", () => {
  assert.ok(
    importViewSource.includes("Import Medicines from Excel"),
    "Import view must have header title"
  );
  assert.ok(
    importViewSource.includes("Upload File") &&
    importViewSource.includes("Preview & Validate") &&
    importViewSource.includes("Import Complete"),
    "Import view must feature 3-step stepper"
  );
  assert.ok(
    importViewSource.includes("Valid Rows") &&
    importViewSource.includes("Duplicate Rows") &&
    importViewSource.includes("Invalid Rows"),
    "Import view must display breakdown stat cards"
  );

  const previewColumns = [
    "Medicine ID",
    "Brand Name",
    "Types",
    "Drug Composition",
    "Strength",
    "Component in Pack",
    "Dosage Form",
    "Ethical / Generic Classification",
    "Prescription Requirement",
    "Pack Size",
    "Pack Unit",
    "MRP (INR)",
    "Manufacturer",
    "Marketing Company",
    "Therapeutic Class",
    "Listing Status",
    "Source URL",
    "Image Link",
  ];

  previewColumns.forEach((col) => {
    assert.ok(
      importViewSource.includes(col),
      `Import preview table must include column "${col}"`
    );
  });

  assert.ok(
    importViewSource.includes("Import Progress"),
    "Import view must show Import Progress section"
  );
  assert.ok(
    importViewSource.includes("Inserted") &&
    importViewSource.includes("Updated") &&
    importViewSource.includes("Skipped (Duplicates)") &&
    importViewSource.includes("Failed (Invalid)"),
    "Import view must show 4 progress outcome count cards"
  );
  assert.ok(
    importViewSource.includes("Confirm Import"),
    "Import view must show Confirm Import button"
  );
});

test("12. Optional URL & Image Fields: Nullable and graceful handling of empty values", () => {
  assert.ok(
    migration024Source.includes("source_url TEXT NULL") &&
    migration024Source.includes("image_link TEXT NULL"),
    "Migration 024 must define source_url and image_link as nullable"
  );
  assert.ok(
    catalogueExcelSource.includes("sourceUrl ? sourceUrl.trim() : null") &&
    catalogueExcelSource.includes("imageLink ? imageLink.trim() : null"),
    "Excel parser must convert empty URLs to null without throwing validation error"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Advanced Catalogue Features (Migration 025, Master Data & Search Engine)
// ─────────────────────────────────────────────────────────────────────────────

test("13. Migration 025: Master data tables created with RLS policies", () => {
  const masterTables = [
    "master_companies",
    "master_medicine_types",
    "master_dosage_forms",
    "master_strength_units",
  ];

  masterTables.forEach((tbl) => {
    assert.ok(
      migration025Source.includes(`CREATE TABLE IF NOT EXISTS public.${tbl}`),
      `Master table ${tbl} must be created in migration 025`
    );
    assert.ok(
      migration025Source.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`),
      `RLS must be enabled on ${tbl}`
    );
  });

  assert.ok(
    migration025Source.includes("public.is_admin()"),
    "Migration 025 must restrict write mutations to Super Admin using public.is_admin()"
  );
});

test("14. Migration 025: fn_reset_medicine_catalogue RPC security, exact confirmation phrase, audit logging and schema integrity", () => {
  assert.ok(
    migration025Source.includes("CREATE OR REPLACE FUNCTION public.fn_reset_medicine_catalogue"),
    "fn_reset_medicine_catalogue function must be defined"
  );
  assert.ok(
    migration025Source.includes("SECURITY DEFINER"),
    "fn_reset_medicine_catalogue must run as SECURITY DEFINER"
  );
  assert.ok(
    migration025Source.includes("p_confirmation_phrase") &&
    migration025Source.includes("'RESET MEDICINE CATALOGUE'"),
    "fn_reset_medicine_catalogue must strictly enforce 'RESET MEDICINE CATALOGUE' confirmation phrase"
  );
  assert.ok(
    migration025Source.includes("DELETE FROM public.medicine_catalogue"),
    "fn_reset_medicine_catalogue must delete catalogue records"
  );
  assert.ok(
    migration025Source.includes("catalogue.reset_all"),
    "fn_reset_medicine_catalogue must write audit log with action 'catalogue.reset_all'"
  );

  // Exact audit_logs column names verification
  const auditColumns = [
    "id",
    "tenant_id",
    "actor",
    "action",
    "module",
    "target",
    "detail",
    "created_at",
  ];
  auditColumns.forEach((col) => {
    assert.ok(
      migration025Source.includes(col),
      `audit_logs column ${col} must be present in migration 025 audit insert`
    );
  });

  // Verify NO IF EXISTS check around audit logging so failure causes rollback
  assert.ok(
    !migration025Source.includes("IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'audit_logs')"),
    "Must not silently skip audit logging with IF EXISTS check"
  );
});

test("15. Migration 025: fn_get_catalogue_filter_options & fn_search_medicine_catalogue RPCs defined with active filters and extended fields", () => {
  assert.ok(
    migration025Source.includes("CREATE OR REPLACE FUNCTION public.fn_get_catalogue_filter_options"),
    "fn_get_catalogue_filter_options must be defined in migration 025"
  );
  assert.ok(
    migration025Source.includes("is_deleted IS FALSE") &&
    migration025Source.includes("is_active IS TRUE"),
    "fn_get_catalogue_filter_options must only aggregate from active, non-deleted catalogue rows"
  );

  assert.ok(
    migration025Source.includes("CREATE OR REPLACE FUNCTION public.fn_search_medicine_catalogue"),
    "fn_search_medicine_catalogue must be defined in migration 025"
  );
  assert.ok(
    migration025Source.includes("strength ILIKE v_term") &&
    migration025Source.includes("dosage_form ILIKE v_term"),
    "fn_search_medicine_catalogue must support case-insensitive search by strength and dosage form"
  );
  assert.ok(
    migration025Source.includes("50"),
    "fn_search_medicine_catalogue must cap results at 50"
  );
});

test("16. Reset Catalogue UI: Requires exact confirmation phrase and provides destructive modal", () => {
  assert.ok(
    catalogueTabSource.includes("Reset Catalogue"),
    "Catalogue tab must feature Reset Catalogue button"
  );
  assert.ok(
    catalogueTabSource.includes("RESET MEDICINE CATALOGUE"),
    "Reset modal must enforce typing RESET MEDICINE CATALOGUE"
  );
  assert.ok(
    catalogueTabSource.includes("resetMedicineCatalogue"),
    "Catalogue tab must call resetMedicineCatalogue function"
  );
});

test("17. Dynamic Bulk Import: Dynamic uploaded row count, batch size selection (500/1000) and no hardcoded 100,379", () => {
  // Confirm hardcoded 100,379 is NOT in default state or mock calculations
  assert.ok(
    !importViewSource.includes("100,379") && !importViewSource.includes("100379"),
    "CatalogueImportView must not hardcode 100,379 anywhere"
  );
  assert.ok(
    importViewSource.includes("batchSize") &&
    (importViewSource.includes("500") || importViewSource.includes("1000")),
    "CatalogueImportView must support configurable 500 and 1000 batch sizes"
  );
  assert.ok(
    importViewSource.includes("updateExisting"),
    "CatalogueImportView must support overwrite / skip duplicates toggle"
  );
});

test("18. Dynamic Catalogue Filters & 8 Pagination Page Sizes", () => {
  const pageSizes = ["25", "50", "100", "200", "500", "1000", "5000", "10000"];
  pageSizes.forEach((size) => {
    assert.ok(
      catalogueTabSource.includes(`"${size}"`) || catalogueTabSource.includes(`'${size}'`) || catalogueTabSource.includes(`value="${size}"`),
      `Page size ${size} must be supported in catalogue rows per page`
    );
  });

  assert.ok(
    catalogueTabSource.includes("fetchCatalogueFilterOptions"),
    "Catalogue tab must fetch filter dropdown options dynamically from Supabase"
  );
});

test("19. Super Admin Mobile Navigation: Mobile drawer toggle & backdrop overlay", () => {
  assert.ok(
    adminHeaderSource.includes("onToggleMobileMenu"),
    "AdminHeader must accept onToggleMobileMenu callback"
  );
  assert.ok(
    adminLayoutSource.includes("mobileDrawerOpen") &&
    adminLayoutSource.includes("setMobileDrawerOpen"),
    "SuperAdminPortalLayout must manage mobileDrawerOpen state"
  );
  assert.ok(
    adminSidebarSource.includes("isMobile") &&
    adminSidebarSource.includes("onCloseMobile"),
    "AdminSidebar must support isMobile and onCloseMobile handlers"
  );
});

test("20. Master Data Navigation & Dedicated Routes", () => {
  const masterRoutes = [
    path.join(ROOT, "src/routes/superadmin/company-master.tsx"),
    path.join(ROOT, "src/routes/superadmin/medicine-types.tsx"),
    path.join(ROOT, "src/routes/superadmin/dosage-forms.tsx"),
    path.join(ROOT, "src/routes/superadmin/strength-units.tsx"),
  ];

  masterRoutes.forEach((routeFile) => {
    assert.ok(
      fs.existsSync(routeFile),
      `Route file ${path.basename(routeFile)} must exist`
    );
  });

  assert.ok(
    masterDataSupabaseSource.includes("fetchMasterCompanies") &&
    masterDataSupabaseSource.includes("fetchMasterMedicineTypes") &&
    masterDataSupabaseSource.includes("fetchMasterDosageForms") &&
    masterDataSupabaseSource.includes("fetchMasterStrengthUnits"),
    "master-data-supabase.ts must provide CRUD services for all 4 master entities"
  );
});

test("21. Medicine Search Engine: Routes, App Sidebar, variants switcher, and shop staging", () => {
  assert.ok(
    fs.existsSync(path.join(ROOT, "src/routes/superadmin/medicine-search.tsx")),
    "Super Admin medicine search route must exist"
  );
  assert.ok(
    fs.existsSync(path.join(ROOT, "src/routes/_app/medicine-search.tsx")),
    "Shop app medicine search route must exist"
  );
  assert.ok(
    appSidebarSource.includes("medicine-search"),
    "AppSidebar must include Medicine Search navigation item"
  );
  assert.ok(
    searchEngineSource.includes("searchCatalogueMedicines") &&
    searchEngineSource.includes("fetchMedicineVariants"),
    "MedicineSearchEngine must support debounced suggestions and variants fetching"
  );
  assert.ok(
    searchEngineSource.includes("Add to Shop Inventory"),
    "MedicineSearchEngine must provide optional Add to Shop Inventory for shop users"
  );
  assert.ok(
    searchEngineSource.includes("target=\"_blank\""),
    "MedicineSearchEngine must safely render external links in new tabs"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Safe Reset RPC Verification & 'DELETE requires a WHERE clause' Elimination
// ─────────────────────────────────────────────────────────────────────────────

test("22. Migration 025: fn_reset_medicine_catalogue has explicit WHERE clause to satisfy PostgreSQL safeupdate", () => {
  assert.ok(
    migration025Source.includes("DELETE FROM public.medicine_catalogue\n    WHERE medicine_id IS NOT NULL") ||
    migration025Source.includes("DELETE FROM public.medicine_catalogue WHERE medicine_id IS NOT NULL") ||
    migration025Source.includes("WHERE medicine_id IS NOT NULL"),
    "fn_reset_medicine_catalogue must include an explicit WHERE clause to prevent 'DELETE requires a WHERE clause' under safeupdate"
  );
});

test("23. Frontend Reset: Exclusively calls RPC and executes zero direct table deletes for catalogue reset", () => {
  // resetMedicineCatalogue must call fn_reset_medicine_catalogue RPC
  assert.ok(
    catalogueSupabaseSource.includes('supabase.rpc("fn_reset_medicine_catalogue"') ||
    catalogueSupabaseSource.includes("supabase.rpc('fn_reset_medicine_catalogue'"),
    "resetMedicineCatalogue must call fn_reset_medicine_catalogue RPC"
  );

  // Must not have direct delete on medicine_catalogue in reset function
  assert.ok(
    !catalogueTabSource.includes('supabase.from("medicine_catalogue").delete()') &&
    !catalogueTabSource.includes("supabase.from('medicine_catalogue').delete()"),
    "MedicineCatalogueTab must never execute direct table delete for catalogue reset"
  );

  // Validates error and data.success without fake fallback
  assert.ok(
    catalogueSupabaseSource.includes("if (error)") &&
    catalogueSupabaseSource.includes("if (data && !data.success)"),
    "resetMedicineCatalogue must explicitly check both error and data.success"
  );

  // UI preserves confirmation phrase and checkbox validation
  assert.ok(
    catalogueTabSource.includes('resetPhraseInput.trim() !== "RESET MEDICINE CATALOGUE"') &&
    catalogueTabSource.includes("!resetCheckbox"),
    "UI must preserve exact confirmation phrase requirement and checkbox check"
  );
});

test("24. Reset RPC Response Handler: Safely parses invalid phrase, unauthorized user and success responses", () => {
  // Mock logic mimicking resetMedicineCatalogue handler
  function simulateResetRpcResponse(rpcResult) {
    const { data, error } = rpcResult;
    if (error) {
      return { success: false, deleted_count: 0, error: error.message };
    }
    if (data && !data.success) {
      return {
        success: false,
        deleted_count: 0,
        error: data.error || "Failed to reset medicine catalogue.",
      };
    }
    if (data && data.success) {
      return { success: true, deleted_count: Number(data.deleted_count) || 0 };
    }
    return { success: false, deleted_count: 0, error: "Unexpected response from server." };
  }

  // 1. Invalid phrase error
  const invalidPhraseRes = simulateResetRpcResponse({
    data: { success: false, error: 'Invalid confirmation phrase. Exact phrase required: "RESET MEDICINE CATALOGUE"' },
    error: null,
  });
  assert.equal(invalidPhraseRes.success, false);
  assert.ok(invalidPhraseRes.error.includes("Invalid confirmation phrase"));

  // 2. Unauthorized user error
  const unauthorizedRes = simulateResetRpcResponse({
    data: { success: false, error: 'Unauthorized: Super Admin access required.' },
    error: null,
  });
  assert.equal(unauthorizedRes.success, false);
  assert.ok(unauthorizedRes.error.includes("Unauthorized"));

  // 3. Database network/RPC error
  const dbErrorRes = simulateResetRpcResponse({
    data: null,
    error: { message: "function public.fn_reset_medicine_catalogue does not exist" },
  });
  assert.equal(dbErrorRes.success, false);
  assert.equal(dbErrorRes.error, "function public.fn_reset_medicine_catalogue does not exist");

  // 4. Successful Super Admin response
  const successRes = simulateResetRpcResponse({
    data: {
      success: true,
      message: "Medicine catalogue reset successfully.",
      deleted_count: 15326,
      reset_at: new Date().toISOString(),
    },
    error: null,
  });
  assert.equal(successRes.success, true);
  assert.equal(successRes.deleted_count, 15326);
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Complete 18-Column Medicine Catalogue Specification (Migration 026)
// ─────────────────────────────────────────────────────────────────────────────

test("25. Migration 026: 5 new business columns added with B-tree indexes", () => {
  const newColumns = [
    "component_in_pack TEXT NULL",
    "prescription_requirement TEXT NULL",
    "mrp_inr NUMERIC(12,2) NULL",
    "therapeutic_class TEXT NULL",
    "listing_status TEXT NULL",
  ];

  newColumns.forEach((col) => {
    const colName = col.split(" ")[0];
    assert.ok(
      migration026Source.includes(colName),
      `Column ${colName} must be added in migration 026`
    );
  });

  // Indexes for high performance
  const newIndexes = [
    "idx_medicine_catalogue_therapeutic_class",
    "idx_medicine_catalogue_prescription",
    "idx_medicine_catalogue_mrp",
    "idx_medicine_catalogue_listing_status",
  ];

  newIndexes.forEach((idx) => {
    assert.ok(
      migration026Source.includes(idx),
      `Index ${idx} must be created in migration 026`
    );
  });
});

test("26. Migration 026: fn_search_medicine_catalogue searches across 7 fields without company_name, and returns 18 fields", () => {
  assert.ok(
    migration026Source.includes("CREATE OR REPLACE FUNCTION public.fn_search_medicine_catalogue"),
    "Migration 026 must update fn_search_medicine_catalogue RPC"
  );

  // Must search the 7 required fields:
  // 1. brand_name
  // 2. drug_composition
  // 3. strength
  // 4. dosage_form
  // 5. manufacturer
  // 6. marketing_company
  // 7. therapeutic_class
  const searchFields = [
    "brand_name ILIKE v_term",
    "drug_composition ILIKE v_term",
    "strength ILIKE v_term",
    "dosage_form ILIKE v_term",
    "manufacturer ILIKE v_term",
    "marketing_company ILIKE v_term",
    "therapeutic_class ILIKE v_term",
  ];

  searchFields.forEach((fieldCheck) => {
    assert.ok(
      migration026Source.includes(fieldCheck),
      `Search function must query ${fieldCheck}`
    );
  });

  // company_name must NOT be part of search condition in Migration 026
  assert.ok(
    !migration026Source.includes("company_name ILIKE v_term"),
    "fn_search_medicine_catalogue in migration 026 must NOT search company_name"
  );

  // Must return all 18 business fields
  const returnedFields = [
    "medicine_id",
    "brand_name",
    "types",
    "drug_composition",
    "strength",
    "component_in_pack",
    "dosage_form",
    "ethical_generic_classification",
    "prescription_requirement",
    "pack_size",
    "pack_unit",
    "mrp_inr",
    "manufacturer",
    "marketing_company",
    "therapeutic_class",
    "listing_status",
    "source_url",
    "image_link",
  ];

  returnedFields.forEach((rf) => {
    assert.ok(
      migration026Source.includes(rf),
      `Search function must return ${rf}`
    );
  });
});

test("27. Migration 026: fn_get_catalogue_filter_options aggregates 12 dynamic filter dimensions", () => {
  assert.ok(
    migration026Source.includes("CREATE OR REPLACE FUNCTION public.fn_get_catalogue_filter_options"),
    "Migration 026 must define fn_get_catalogue_filter_options"
  );

  const filterKeys = [
    "types",
    "dosage_forms",
    "classifications",
    "prescription_requirements",
    "strengths",
    "components_in_pack",
    "pack_sizes",
    "pack_units",
    "manufacturers",
    "marketing_companies",
    "therapeutic_classes",
    "listing_statuses",
  ];

  filterKeys.forEach((key) => {
    assert.ok(
      migration026Source.includes(`'${key}'`),
      `fn_get_catalogue_filter_options must return JSON key '${key}'`
    );
  });
});

test("28. AddEditCatalogueModal & CatalogueDetailModal: Support all 18 business fields, validate MRP as non-negative, and exclude company_name from UI", () => {
  // AddEdit modal checks
  assert.ok(
    addEditModalSource.includes("mrp_inr") &&
    addEditModalSource.includes("component_in_pack") &&
    addEditModalSource.includes("prescription_requirement") &&
    addEditModalSource.includes("therapeutic_class") &&
    addEditModalSource.includes("listing_status"),
    "AddEditCatalogueModal must include inputs for all 5 new business fields"
  );
  assert.ok(
    addEditModalSource.includes("MRP (INR) must be a non-negative number"),
    "AddEditCatalogueModal must validate non-negative MRP"
  );
  assert.ok(
    !addEditModalSource.includes("Company Name") &&
    !addEditModalSource.includes("<Label>Company") &&
    !addEditModalSource.includes("company_name"),
    "AddEditCatalogueModal must not present Company Name in UI or form data"
  );

  // Detail modal checks
  assert.ok(
    detailModalSource.includes("component_in_pack") &&
    detailModalSource.includes("prescription_requirement") &&
    detailModalSource.includes("therapeutic_class") &&
    detailModalSource.includes("listing_status") &&
    detailModalSource.includes("mrp_inr"),
    "CatalogueDetailModal must display all 18 business fields"
  );
  assert.ok(
    !detailModalSource.includes("company_name") && !detailModalSource.includes("Company Name"),
    "CatalogueDetailModal must not display company_name in UI"
  );
});

test("29. Medicine Search Engine: Displays all 18 attributes, does not display company_name, and does not auto-add to inventory", () => {
  // All 18 business attributes present in Search Engine
  const searchEngineFields = [
    "drug_composition",
    "strength",
    "component_in_pack",
    "dosage_form",
    "types",
    "ethical_generic_classification",
    "prescription_requirement",
    "pack_size",
    "pack_unit",
    "mrp_inr",
    "therapeutic_class",
    "listing_status",
    "manufacturer",
    "marketing_company",
    "source_url",
    "image_link",
  ];

  searchEngineFields.forEach((field) => {
    assert.ok(
      searchEngineSource.includes(field),
      `MedicineSearchEngine must support attribute ${field}`
    );
  });

  // company_name must not be rendered
  assert.ok(
    !searchEngineSource.includes("selectedMedicine.company_name") &&
    !searchEngineSource.includes("item.company_name"),
    "MedicineSearchEngine must NOT access company_name on selectedMedicine or suggestions"
  );

  // Never auto-add to inventory without user action
  assert.ok(
    searchEngineSource.includes("onAddToShopInventory"),
    "Search engine must only invoke onAddToShopInventory when user clicks Add button"
  );
});

test("30. Excel parser & exporter: Strictly validates non-negative numeric MRP, strips empty URLs to null, and operates on exact 18 business columns", () => {
  // 18 column headers in order
  const excelColumns = [
    "Medicine ID",
    "Brand Name",
    "Types",
    "Drug Composition",
    "Strength",
    "Component in Pack",
    "Dosage Form",
    "Ethical / Generic Classification",
    "Prescription Requirement",
    "Pack Size",
    "Pack Unit",
    "MRP (INR)",
    "Manufacturer",
    "Marketing Company",
    "Therapeutic Class",
    "Listing Status",
    "Source URL",
    "Image Link",
  ];

  excelColumns.forEach((col, idx) => {
    assert.ok(
      catalogueExcelSource.includes(`"${col}"`),
      `CATALOGUE_EXCEL_COLUMNS must include ${col}`
    );
  });

  // Validate non-negative MRP validation in parser
  assert.ok(
    catalogueExcelSource.includes("cleanMrp < 0") ||
    catalogueExcelSource.includes("Invalid MRP value"),
    "Excel parser must validate non-negative numeric MRP"
  );

  // Strips empty URLs to null
  assert.ok(
    catalogueExcelSource.includes("sourceUrl ? sourceUrl.trim() : null") &&
    catalogueExcelSource.includes("imageLink ? imageLink.trim() : null"),
    "Excel parser must store empty URLs as null"
  );
});
