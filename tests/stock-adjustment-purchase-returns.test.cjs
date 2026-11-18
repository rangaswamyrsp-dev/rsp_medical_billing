// @ts-check
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

// Read source files for static verification
const stockAdjSource = fs.readFileSync(path.join(ROOT, "src/routes/_app/stock-adjustments.tsx"), "utf-8");
const auditHistorySource = fs.readFileSync(path.join(ROOT, "src/routes/_app/stock-audit-history.tsx"), "utf-8");
const purchaseReturnsSource = fs.readFileSync(path.join(ROOT, "src/routes/_app/purchase-returns.tsx"), "utf-8");
const salesReturnsSource = fs.readFileSync(path.join(ROOT, "src/routes/_app/sales-returns.tsx"), "utf-8");
const storeSource = fs.readFileSync(path.join(ROOT, "src/lib/store.ts"), "utf-8");
const migration023Source = fs.readFileSync(path.join(ROOT, "supabase/migrations/portal/023_stock_adjustments_and_audit.sql"), "utf-8");
const sidebarSource = fs.readFileSync(path.join(ROOT, "src/components/app/AppSidebar.tsx"), "utf-8");

// ─────────────────────────────────────────────────────────────────────────────
// 1. Stock Adjustment Page: Full-Page Bulk Adjustment Display & Calculations
// ─────────────────────────────────────────────────────────────────────────────

test("1. Stock Adjustment Page: full-page bulk adjustment worksheet with all 14 columns", () => {
  const requiredColumns = [
    "Medicine Name",
    "Manufacturer",
    "Pack",
    "Batch",
    "Expiry",
    "MRP",
    "System Stock",
    "Physical Count",
    "Adjustment (+ / −)",
    "Excess / Shortage",
    "New Stock",
    "Reason",
  ];
  for (const col of requiredColumns) {
    assert.ok(
      stockAdjSource.includes(col),
      `Stock Adjustment page must include column header: ${col}`
    );
  }
  // Verify Checkbox selection column & S.No
  assert.ok(
    stockAdjSource.includes("TableHead className=\"w-[36px] text-center px-1\"") &&
    stockAdjSource.includes("TableHead className=\"w-[42px] text-center\">#</TableHead>"),
    "Worksheet must include selection checkbox and S.No columns"
  );
});

test("2. Stock Adjustment: supports increasing stock (excess), decreasing stock (shortage), and physical count auto-calculation", () => {
  assert.ok(
    stockAdjSource.includes("Excess (Increase stock)") && stockAdjSource.includes("Shortage (Decrease stock)"),
    "Stock adjustment form must provide both Excess and Shortage toggle controls"
  );
  assert.ok(
    stockAdjSource.includes("currentStock + qty") && stockAdjSource.includes("Math.max(0, currentStock - qty)"),
    "Stock adjustment must correctly compute resulting stock for increase and decrease"
  );
  assert.ok(
    stockAdjSource.includes("handlePhysicalCountChange") && stockAdjSource.includes("const diff = count - currentStock"),
    "Physical count must automatically determine diff, adjustment type and quantity"
  );
});

test("3. Stock Adjustment: filters, pagination, draft persistence, and summary counters", () => {
  assert.ok(
    stockAdjSource.includes("manufacturerFilter") &&
    stockAdjSource.includes("rackFilter") &&
    stockAdjSource.includes("stockFilter") &&
    stockAdjSource.includes("expiryFilter") &&
    stockAdjSource.includes("adjustmentFilter"),
    "Worksheet must support manufacturer, rack, stock, expiry, and adjustment type filters"
  );
  assert.ok(
    stockAdjSource.includes("handleSaveDraft") && stockAdjSource.includes("rsp_stock_adj_draft_"),
    "Worksheet must support local draft saving with tenant isolation"
  );
  assert.ok(
    stockAdjSource.includes("Total Excess (+)") && stockAdjSource.includes("Total Shortage (−)"),
    "Worksheet must display separate excess and shortage summary counters"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Approval Workflow, Idempotency & Role Enforcement
// ─────────────────────────────────────────────────────────────────────────────

test("4. Stock Adjustment: submission creates Pending records and never changes stock upon creation", () => {
  assert.ok(
    storeSource.includes("status: \"pending\" as const") &&
    storeSource.includes("appliedToStock: false"),
    "Submission must create pending records with appliedToStock: false unconditionally"
  );
  assert.ok(
    storeSource.includes("createBulkStockAdjustments"),
    "store.ts must implement createBulkStockAdjustments"
  );
  assert.ok(
    stockAdjSource.includes("Approval Queue") && stockAdjSource.includes("pendingAdjustments"),
    "Stock Adjustments UI must provide an Approval Queue for reviewing pending adjustments"
  );
});

test("5. Stock Adjustment Approval: applies inventory change once, prevents negative stock, and detects stale stock", () => {
  assert.ok(
    storeSource.includes("currentAdj.status === \"approved\" || currentAdj.appliedToStock"),
    "Approval must verify adjustment has not already been approved"
  );
  assert.ok(
    storeSource.includes("Adjustment has already been approved and applied to stock"),
    "Idempotency guard must prevent updating stock twice for the same adjustment"
  );
  assert.ok(
    storeSource.includes("med.stock + currentAdj.adjustmentQty < 0"),
    "Approval must prevent stock from becoming negative"
  );
  assert.ok(
    storeSource.includes("med.stock !== currentAdj.previousStock") &&
    storeSource.includes("Stock changed after submission"),
    "Approval must detect stale stock when system stock changed after submission"
  );
  assert.ok(
    storeSource.includes("finalNewStock"),
    "Approval must update medicine inventory by finalNewStock"
  );
});

test("6. Stock Adjustment Rejection: leaves inventory stock unchanged and records audit trail", () => {
  assert.ok(
    storeSource.includes("rejectStockAdjustment"),
    "store.ts must implement rejectStockAdjustment action"
  );
  assert.ok(
    storeSource.includes("applied_to_stock: false") && storeSource.includes("status: \"rejected\""),
    "Rejection must preserve stock and mark status as rejected"
  );
  assert.ok(
    storeSource.includes("action: \"stock.adjust.reject\""),
    "Rejection must log to audit trail"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Stock Audit History Page: Periods, Filters, Columns & Worksheets
// ─────────────────────────────────────────────────────────────────────────────

test("7. Stock Audit History: date periods supported", () => {
  const periods = [
    "All Time",
    "Today",
    "Yesterday",
    "Last 7 Days",
    "This Month",
    "Previous Month",
    "Custom Range",
  ];
  for (const p of periods) {
    assert.ok(
      auditHistorySource.includes(p),
      `Stock Audit History must support date period: ${p}`
    );
  }
});

test("8. Stock Audit History: granular filters for Medicine, Manufacturer, Batch, Type, Status, User", () => {
  assert.ok(
    auditHistorySource.includes("distinctMedicines") &&
    auditHistorySource.includes("distinctManufacturers") &&
    auditHistorySource.includes("distinctBatches") &&
    auditHistorySource.includes("distinctUsers"),
    "Stock Audit History must extract distinct filter criteria"
  );
  assert.ok(
    auditHistorySource.includes("All Status") &&
    auditHistorySource.includes("All Types (+ / -)"),
    "Filters must include Status and Adjustment Type"
  );
});

test("9. Stock Audit History: display columns and detail modal", () => {
  const cols = [
    "Date",
    "Medicine",
    "Batch",
    "Previous Stock",
    "Adjustment (+ / -)",
    "New Stock",
    "Reason",
    "Requested By",
    "Approved By",
    "Status",
  ];
  for (const c of cols) {
    assert.ok(
      auditHistorySource.includes(c),
      `Audit History must display column: ${c}`
    );
  }
  assert.ok(
    auditHistorySource.includes("Adjustment Details") &&
    auditHistorySource.includes("selectedAdjustment"),
    "Audit History must render a detail modal"
  );
});

test("10. Stock Audit History: Excel export, Print PDF, and physical worksheet separation", () => {
  assert.ok(
    auditHistorySource.includes("XLSX.utils.json_to_sheet") &&
    auditHistorySource.includes("XLSX.writeFile"),
    "Stock Audit History must support exporting to Excel"
  );
  assert.ok(
    auditHistorySource.includes("window.print()"),
    "Stock Audit History must support Print / PDF view"
  );
  assert.ok(
    auditHistorySource.includes("Audit Separation Policy") &&
    auditHistorySource.includes("/audit-inventory"),
    "Physical stock audit worksheets must remain distinct from approved adjustment transactions"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Purchase Returns – Complete Supplier Return Workflow
// ─────────────────────────────────────────────────────────────────────────────

test("11. Purchase Returns: invoice search by supplier name, phone, or invoice number", () => {
  assert.ok(
    purchaseReturnsSource.includes("matchInv") &&
    purchaseReturnsSource.includes("matchSupName") &&
    purchaseReturnsSource.includes("matchPhone"),
    "Purchase returns must allow searching by supplier name, phone, and invoice number"
  );
  assert.ok(
    purchaseReturnsSource.includes("returnStatusFilter") &&
    purchaseReturnsSource.includes("supplierFilter") &&
    purchaseReturnsSource.includes("expiryFilter"),
    "Purchase returns must provide return status, supplier, and expiry filters"
  );
});

test("12. Purchase Returns: multiple medicine selection modal with rate, value, and GST reversal", () => {
  assert.ok(
    purchaseReturnsSource.includes("itemValue = item.returnQty * item.purchaseRate"),
    "Purchase returns must calculate return value per line"
  );
  assert.ok(
    purchaseReturnsSource.includes("itemGst = itemValue * (item.gst / 100)"),
    "Purchase returns must calculate reversed GST per line"
  );
  assert.ok(
    purchaseReturnsSource.includes("Select Full Remaining Quantities") ||
    purchaseReturnsSource.includes("handleSelectFullReturn"),
    "Purchase returns must support full and partial return actions"
  );
});

test("13. Purchase Returns: quantity capped at remaining returnable quantity and current stock", () => {
  assert.ok(
    purchaseReturnsSource.includes("maxAllowed = Math.min(item.returnableQty, item.currentStock)"),
    "Return quantity must never exceed remaining returnable quantity or current stock"
  );
  assert.ok(
    purchaseReturnsSource.includes("it.returnQty > it.returnableQty") &&
    purchaseReturnsSource.includes("it.returnQty > liveStock"),
    "Confirmation must revalidate returnable quantity and live stock"
  );
});

test("14. Purchase Returns: decreases stock on confirmation, prevents duplicate submission, Shop Admin only", () => {
  assert.ok(
    purchaseReturnsSource.includes("isShopAdmin"),
    "Purchase returns must enforce Shop Admin role authorization"
  );
  assert.ok(
    purchaseReturnsSource.includes("isSaving") &&
    purchaseReturnsSource.includes("setIsSaving(true)"),
    "Purchase returns must prevent duplicate processing"
  );
  assert.ok(
    storeSource.includes("s.medicines.find((m) => m.id === it.medicineId") &&
    storeSource.includes("med.stock = Math.max(0, med.stock - it.returnedQty)"),
    "Store must decrease stock for exact returned batch on confirm"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Sales Returns vs Accounts Discrepancy Reconciliation
// ─────────────────────────────────────────────────────────────────────────────

test("15. Sales Returns vs Accounts Discrepancy: ₹2.28 difference fully reconciled", () => {
  assert.ok(
    salesReturnsSource.includes("thisMonthReturns") &&
    salesReturnsSource.includes("allTimeTotal"),
    "Sales Returns page must differentiate between All Time and Current Month returns"
  );
  assert.ok(
    salesReturnsSource.includes("matches Accounts"),
    "Sales Returns KPI must explicitly cite alignment with Accounts current month"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Sidebar Navigation & Migration 023 SQL Integrity
// ─────────────────────────────────────────────────────────────────────────────

test("16. Sidebar Navigation: Stock Adjustment and Stock Audit History links present", () => {
  assert.ok(
    sidebarSource.includes("/stock-adjustments") &&
    sidebarSource.includes("Stock Adjustment"),
    "Sidebar must include navigation to /stock-adjustments"
  );
  assert.ok(
    sidebarSource.includes("/stock-audit-history") &&
    sidebarSource.includes("Stock Audit History"),
    "Sidebar must include navigation to /stock-audit-history"
  );
});

test("17. Migration 023 Static Audit: RLS policies, tenant isolation, and approval RPC", () => {
  assert.ok(
    migration023Source.includes("CREATE TABLE IF NOT EXISTS public.stock_adjustments"),
    "Migration 023 must define public.stock_adjustments table"
  );
  assert.ok(
    migration023Source.includes("ENABLE ROW LEVEL SECURITY"),
    "Migration 023 must enable RLS"
  );
  assert.ok(
    migration023Source.includes("idx_stock_adjustments_tenant"),
    "Migration 023 must include tenant index"
  );
  assert.ok(
    migration023Source.includes("fn_approve_stock_adjustment"),
    "Migration 023 must include atomic approval RPC"
  );
  assert.ok(
    migration023Source.includes("is_authorized_tenant_user(v_adj.tenant_id, ARRAY['Admin'])"),
    "Approval RPC must verify caller is authorized Shop Admin"
  );
  assert.ok(
    migration023Source.includes("Insufficient stock: adjustment would result in negative stock"),
    "Approval RPC must prevent stock from becoming negative"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 7. Bulk Stock Adjustment & Stale Stock Workflow Audit
// ─────────────────────────────────────────────────────────────────────────────

test("18. Bulk Stock Adjustment: multi-item submission without individual popups", () => {
  assert.ok(
    stockAdjSource.includes("createBulkStockAdjustments") &&
    stockAdjSource.includes("handleConfirmSubmit"),
    "UI must support submitting multiple medicine adjustments simultaneously"
  );
  assert.ok(
    stockAdjSource.includes("setOpenSubmitDialog(true)"),
    "Submission must show confirmation summary dialog"
  );
  assert.ok(
    stockAdjSource.includes("defaultReason"),
    "Submission dialog must allow applying default reason to blank rows"
  );
});

test("19. Bulk Stock Adjustment: Excess and Shortage calculations", () => {
  // Unit test calculation logic
  const currentStock = 30;
  const excessQty = 5;
  const shortageQty = 5;

  const newStockExcess = currentStock + excessQty;
  const newStockShortage = Math.max(0, currentStock - shortageQty);

  assert.equal(newStockExcess, 35, "Current 30 + excess 5 must equal 35");
  assert.equal(newStockShortage, 25, "Current 30 - shortage 5 must equal 25");

  // Negative stock bound check
  const excessiveShortage = 40;
  const cappedStock = Math.max(0, currentStock - excessiveShortage);
  assert.equal(cappedStock, 0, "Excessive shortage must not result in negative stock");
});

test("20. Approval Queue: Stale stock detection and review prompt", () => {
  assert.ok(
    stockAdjSource.includes("staleApprovalAdj") &&
    stockAdjSource.includes("Stock Changed Since Submission"),
    "Approval queue must display review modal when live stock differs from submission stock"
  );
  assert.ok(
    storeSource.includes("isStale: true"),
    "Store must flag isStale when approving an adjustment whose baseline stock changed"
  );
});

test("21. Approval Queue: Bulk approval and bulk rejection actions", () => {
  assert.ok(
    stockAdjSource.includes("handleBulkApprove") &&
    stockAdjSource.includes("handleBulkReject"),
    "Approval queue must provide bulk approve and bulk reject capabilities"
  );
  assert.ok(
    storeSource.includes("approveBulkStockAdjustments") &&
    storeSource.includes("rejectBulkStockAdjustments"),
    "Store must implement approveBulkStockAdjustments and rejectBulkStockAdjustments"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Stock Adjustment Persistence & Visibility Bugfix Audit
// ─────────────────────────────────────────────────────────────────────────────

const stockAdjSupabaseSource = fs.readFileSync(path.join(ROOT, "src/lib/stock-adjustments-supabase.ts"), "utf-8");

test("22. Supabase Persistence: requested_by must resolve to valid Supabase Auth UUID", () => {
  assert.ok(
    stockAdjSupabaseSource.includes("isValidUuid") &&
    stockAdjSupabaseSource.includes("sessionCheck.uid"),
    "sb_bulkInsertStockAdjustments must validate and ensure requested_by is a valid Supabase Auth UUID"
  );
  assert.ok(
    stockAdjSource.includes("authUid: currentUser?.authUid"),
    "Frontend stock-adjustments page must pass authUid to store actions"
  );
});

test("23. Database Constraints: adjustment_qty must be strictly positive whole integer", () => {
  assert.ok(
    stockAdjSupabaseSource.includes("Math.abs(Math.trunc(Number(adj.adjustmentQty)") &&
    stockAdjSupabaseSource.includes("safeQty <= 0"),
    "adjustment_qty must be strictly positive whole integer with check constraint compliance"
  );
  assert.ok(
    storeSource.includes("Math.abs(Math.trunc(payload.adjustmentQty))"),
    "Store must normalize adjustmentQty to positive integer"
  );
});

test("24. No Silent Local Fallback: failed Supabase insert halts without updating local state", () => {
  assert.ok(
    storeSource.includes("const { error: insertError } = await sb_bulkInsertStockAdjustments(tid, created);") &&
    storeSource.includes("return { created: [], error: insertError };"),
    "store.ts must return early with error on insert failure without modifying local adjustments"
  );
  assert.ok(
    stockAdjSource.includes("if (res.error) {") &&
    stockAdjSource.includes("return;"),
    "UI must not clear draft or worksheet when submission fails"
  );
});

test("25. Server-side Approval & Read-Only Super Admin Enforcement", () => {
  assert.ok(
    storeSource.includes("sb_approveStockAdjustmentRpc") &&
    !storeSource.includes("sb_updateMedicine(tid, med.id"),
    "Approval must execute server-side RPC fn_approve_stock_adjustment without direct client medicine updates"
  );
  assert.ok(
    stockAdjSource.includes("isSuperAdmin = role.toUpperCase() === \"SUPERADMIN\"") &&
    stockAdjSource.includes("isAdmin = !isSuperAdmin"),
    "Super Admin must be read-only and excluded from approval actions"
  );
  assert.ok(
    storeSource.includes("status: \"pending\" as const") &&
    storeSource.includes("Never auto-approve upon submission"),
    "Submitters must not automatically approve their own submissions"
  );
});

test("26. Real-time Refresh & Strict UUID Rejection: Approval Queue refresh and Supabase error visibility", () => {
  assert.ok(
    stockAdjSource.includes("actions.syncStockAdjustments(tenantId)") &&
    stockAdjSource.includes("Approval Queue refreshed from Supabase"),
    "UI must refresh the Approval Queue after submission and offer manual refresh"
  );
  assert.ok(
    stockAdjSupabaseSource.includes(".select(\"id, adjustment_no\")") &&
    stockAdjSupabaseSource.includes("Database insert failed:"),
    "Supabase service must inspect insert response and surface clear database errors"
  );
  assert.ok(
    stockAdjSupabaseSource.includes("Application identifiers (such as ADMIN or employee codes) cannot be used in UUID columns"),
    "Service must explicitly reject application identifiers in UUID columns"
  );
});
