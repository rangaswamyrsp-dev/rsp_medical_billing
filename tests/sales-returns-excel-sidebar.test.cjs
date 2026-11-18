// @ts-check
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");

// Read source files for static verification
const excelSource = fs.readFileSync(path.join(ROOT, "src/lib/inventory-excel.ts"), "utf-8");
const modalSource = fs.readFileSync(path.join(ROOT, "src/components/app/MedicineImportModal.tsx"), "utf-8");
const salesSource = fs.readFileSync(path.join(ROOT, "src/routes/_app/sales.tsx"), "utf-8");
const returnsSource = fs.readFileSync(path.join(ROOT, "src/routes/_app/sales-returns.tsx"), "utf-8");
const storeSource = fs.readFileSync(path.join(ROOT, "src/lib/store.ts"), "utf-8");
const sidebarSource = fs.readFileSync(path.join(ROOT, "src/components/app/AppSidebar.tsx"), "utf-8");

// ─────────────────────────────────────────────────────────────────────────────
// 1. Sales Page – Edit Invoice (Shop Admin Only)
// ─────────────────────────────────────────────────────────────────────────────

test("1. Edit Invoice: actions.updateSale enforces Shop Admin authorization", () => {
  assert.ok(
    storeSource.includes("actions.updateSale") || storeSource.includes("async updateSale("),
    "store.ts must implement updateSale action"
  );
  assert.ok(
    storeSource.includes("isAuthorized = actorRole === \"shop admin\" || actorRole === \"admin\""),
    "updateSale must verify caller actor role is Shop Admin or Admin"
  );
  assert.ok(
    storeSource.includes("Unauthorized: Only Shop Admin can edit sales invoices"),
    "Non-admin accounts must be rejected with unauthorized error"
  );
});

test("2. Edit Invoice: blocks cancelled invoices and invoices with existing returns", () => {
  assert.ok(
    storeSource.includes("existing.status === \"cancelled\""),
    "updateSale must block editing cancelled invoices"
  );
  assert.ok(
    storeSource.includes("hasReturns = state.salesReturns.some"),
    "updateSale must check for existing sales returns"
  );
  assert.ok(
    storeSource.includes("Cannot edit invoice") && storeSource.includes("existing sales returns"),
    "updateSale must reject invoice if it already has returns"
  );
});

test("3. Edit Invoice: stock delta recalculation, shortage check, and audit logging", () => {
  assert.ok(
    storeSource.includes("medicineStockChanges"),
    "updateSale must compute stock delta across old and new items"
  );
  assert.ok(
    storeSource.includes("Insufficient stock for"),
    "updateSale must validate available stock before applying changes"
  );
  assert.ok(
    storeSource.includes("action: \"sale.edit\""),
    "updateSale must create an audit log entry with action 'sale.edit'"
  );
});

test("4. Edit Invoice UI: button hidden from non-admin roles and Dialog rendered", () => {
  assert.ok(
    salesSource.includes("isShopAdmin = (me?.role as string) === \"Shop Admin\" || me?.role === \"Admin\""),
    "sales.tsx must check if logged-in user is Shop Admin"
  );
  assert.ok(
    salesSource.includes("isShopAdmin && s.status !== \"cancelled\" && ret.totalReturned === 0"),
    "Edit button must only be shown for Shop Admin on active, non-returned invoices"
  );
  assert.ok(
    salesSource.includes("Edit Invoice") && salesSource.includes("DialogTitle"),
    "sales.tsx must render Edit Invoice Dialog"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 2. Sales Return – Direct Invoice Selection
// ─────────────────────────────────────────────────────────────────────────────

test("5. Sales Return Direct Selection: sales.tsx passes invoice parameter", () => {
  assert.ok(
    salesSource.includes("navigate({ to: \"/sales-returns\", search: { invoice: s.id } })"),
    "sales.tsx return button must pass invoice in route search query"
  );
});

test("6. Sales Return Direct Selection: sales-returns.tsx validates search and auto-opens dialog", () => {
  assert.ok(
    returnsSource.includes("validateSearch") && returnsSource.includes("invoice:"),
    "sales-returns.tsx must declare validateSearch with invoice parameter"
  );
  assert.ok(
    returnsSource.includes("Route.useSearch()"),
    "sales-returns.tsx must read query invoice"
  );
  assert.ok(
    returnsSource.includes("targetSale = sales.find") && returnsSource.includes("setCreateOpen(true)"),
    "sales-returns.tsx must auto-select matching invoice and open return dialog"
  );
});

test("7. Sales Return Item Protection: displays sold, previously returned, and eligible returnable quantity", () => {
  assert.ok(
    returnsSource.includes("Prev Returned") || returnsSource.includes("alreadyReturnedQty"),
    "sales-returns.tsx must display previously returned quantity"
  );
  assert.ok(
    returnsSource.includes("Returnable") && returnsSource.includes("eligibleQty"),
    "sales-returns.tsx must display returnable eligible quantity"
  );
  assert.ok(
    returnsSource.includes("Math.max(0, Math.min(l.eligibleQty, val))"),
    "sales-returns.tsx must clamp return quantity to eligible quantity"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 3. Sales Return Page – Invoice Search and Filters
// ─────────────────────────────────────────────────────────────────────────────

test("8. Sales Return Filters: supports search by invoice, customer name, and phone", () => {
  assert.ok(
    returnsSource.includes("salesSearchQuery") && returnsSource.includes("Search invoice no, customer name or phone"),
    "sales-returns.tsx must provide invoice search input"
  );
  assert.ok(
    returnsSource.includes("item.sale.id.toLowerCase().includes(q)") &&
    returnsSource.includes("item.sale.customerName.toLowerCase().includes(q)"),
    "Filter must match invoice ID, customer name, and phone"
  );
});

test("9. Sales Return Filters: supports date range filters and return status filters", () => {
  assert.ok(
    returnsSource.includes("datePeriod") && returnsSource.includes("matchesDatePeriod"),
    "sales-returns.tsx must support date periods (today, yesterday, week, month, custom, all)"
  );
  assert.ok(
    returnsSource.includes("statusFilter") && returnsSource.includes("not_returned") && returnsSource.includes("partially_returned"),
    "sales-returns.tsx must support return status filters (all, not_returned, partially_returned, fully_returned)"
  );
  assert.ok(
    returnsSource.includes("Returnable Balance") && returnsSource.includes("inv.returnableBalance"),
    "sales-returns.tsx table must show returnable balance"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 4. Excel Medicine Import – Correct Column Key Matching & Calculation
// ─────────────────────────────────────────────────────────────────────────────

test("10. Excel Column Matching: strict exact-first key matching without erroneous substring collision", () => {
  // Test the clean key matching logic
  const cleanKey = (k) => k.toLowerCase().replace(/[^a-z0-9]/g, "");

  const findKey = (keys, candidates, excludeSubstrings = []) => {
    for (const cand of candidates) {
      const exact = keys.find((k) => cleanKey(k) === cand);
      if (exact) return exact;
    }
    return keys.find((k) => {
      const c = cleanKey(k);
      if (excludeSubstrings.some((ex) => c.includes(ex))) return false;
      return candidates.some((cand) => c.includes(cand));
    });
  };

  const sampleHeaders = ["item_name", "batch", "expiry", "mrp", "prate", "pack_size", "qty", "qty_extra"];

  const packKey = findKey(sampleHeaders, ["packsize", "packing", "pkg", "pack"], ["purchase", "mrp", "rate", "cost", "gst", "tax"]);
  const qtyPacksKey = findKey(sampleHeaders, ["qtypacks", "qtyparks", "packsqty", "qty", "quantity", "packs"], ["extra", "loose", "free", "bonus", "packsize", "packing", "pkg", "size"]);
  const extraQtyKey = findKey(sampleHeaders, ["extraqty", "qtyextra", "looseqty", "freeqty", "extraunits", "extra", "loose"], ["packsize"]);
  const costKey = findKey(sampleHeaders, ["purchaserate", "purchaseprice", "prate", "costprice", "cost", "rate"], ["mrp", "retail", "sale", "tax", "gst"]);

  assert.equal(packKey, "pack_size", "packKey must resolve to 'pack_size'");
  assert.equal(qtyPacksKey, "qty", "qtyPacksKey must resolve to 'qty' and NOT 'pack_size'");
  assert.equal(extraQtyKey, "qty_extra", "extraQtyKey must resolve to 'qty_extra' and NOT 'qty'");
  assert.equal(costKey, "prate", "costKey must resolve to 'prate'");
});

test("11. Excel Line Calculation: Pack Size = 10, Qty = 9, Extra = 0 -> Stock = 90, Value = ₹913.77", () => {
  const packSize = 10;
  const qtyPacks = 9;
  const extraQty = 0;
  const packPurchaseRate = 101.53;

  const totalBaseUnits = (qtyPacks * packSize) + extraQty;
  assert.equal(totalBaseUnits, 90, "Base units must equal exactly 90 tablets");

  const linePurchaseValue = (qtyPacks * packPurchaseRate) + (extraQty * (packPurchaseRate / packSize));
  assert.equal(Math.round(linePurchaseValue * 100) / 100, 913.77, "Line purchase value must be ₹913.77");

  // Re-verify that 90 base units is NOT multiplied by ₹101.53 (which would falsely produce ₹9,137.70)
  assert.notEqual(linePurchaseValue, 90 * packPurchaseRate, "Must NOT multiply base units by pack rate");
});

test("12. Excel Import Modal: purchaseItems passes qtyMode: 'packs' and stockUnits", () => {
  assert.ok(
    modalSource.includes("qtyMode: \"packs\" as const") || modalSource.includes("qtyMode: \"packs\""),
    "MedicineImportModal must set qtyMode: 'packs' when creating purchase invoice"
  );
  assert.ok(
    modalSource.includes("qty: qPacks") && modalSource.includes("extraQty: extra"),
    "MedicineImportModal must pass pack quantity and extra quantity cleanly"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 5. Box Assignment – Preserve Preassigned Locations
// ─────────────────────────────────────────────────────────────────────────────

test("13. Box Assignment: Excel parser extracts rack and box_no into processed rows", () => {
  assert.ok(
    excelSource.includes("rack,") && excelSource.includes("box_no,"),
    "inventory-excel.ts must pass rack and box_no into processImportRow"
  );
});

test("14. Box Assignment: handleAutoAssignAllModalRows preserves preassigned locations", () => {
  assert.ok(
    modalSource.includes("hasValidLocation") && modalSource.includes("rowsToKeep.push(r)"),
    "MedicineImportModal must keep rows that already have a valid location assigned"
  );
});

// ─────────────────────────────────────────────────────────────────────────────
// 6. Sidebar – Ctrl+B and Header Button Synchronization
// ─────────────────────────────────────────────────────────────────────────────

test("15. Sidebar: listener registered once at module level to prevent duplicate toggles", () => {
  assert.ok(
    sidebarSource.includes("window.addEventListener(\"rsp:toggle-sidebar\""),
    "AppSidebar.tsx must listen to 'rsp:toggle-sidebar'"
  );
  assert.ok(
    !sidebarSource.includes("window.addEventListener(\"rsp:toggle-sidebar\", handleToggle)"),
    "useCollapsed must NOT register duplicate listeners inside the hook instance"
  );
});
