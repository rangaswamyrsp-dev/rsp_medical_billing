// ── RSP MediBill: Billing & POS Improvements Regression Test Suite ───────────
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const dashboardPath = path.resolve(__dirname, '../src/routes/_app/dashboard.tsx');
const billingPath = path.resolve(__dirname, '../src/routes/_app/index.tsx');
const sidebarPath = path.resolve(__dirname, '../src/components/app/AppSidebar.tsx');
const headerPath = path.resolve(__dirname, '../src/components/app/AppHeader.tsx');

const dashboardSource = fs.readFileSync(dashboardPath, 'utf8');
const billingSource = fs.readFileSync(billingPath, 'utf8');
const sidebarSource = fs.readFileSync(sidebarPath, 'utf8');
const headerSource = fs.readFileSync(headerPath, 'utf8');

// ── 1. Dashboard Net Profit & COGS Calculation ──────────────────────────────
test('1. Dashboard Net Profit: COGS calculated from actual batch purchase cost and not copied from Sales', () => {
  assert.ok(
    dashboardSource.includes('totalCogs += unitCost * itQty'),
    'Dashboard must accumulate COGS using unit purchase cost * sold quantity'
  );
  assert.ok(
    dashboardSource.includes('calculateUnitPurchaseRate'),
    'Dashboard must use calculateUnitPurchaseRate for unit purchase cost'
  );
  assert.ok(
    dashboardSource.includes('isProfitAvailable ? Math.round(totalIncome - totalCogs - actualExpenses) : null'),
    'Net Profit must be calculated as Revenue - COGS - Actual Expenses, or null if cost data unavailable'
  );
  assert.ok(
    dashboardSource.includes('value: data.netProfit !== null ? money(data.netProfit) : "Unavailable"'),
    'Dashboard UI must display "Unavailable" if cost data is missing instead of equating to Sales'
  );
  assert.ok(
    dashboardSource.includes('actualExpenses = manualExpenseTotal + salaryExpenseTotal'),
    'Today\'s Expenses must reflect actual recorded expenses (manual expenses + salary payments)'
  );
});

// ── 2. Sidebar Expand / Collapse State Reactivity ───────────────────────────
test('2. Sidebar Expand / Collapse: Shared listener set and toggle synchronization', () => {
  assert.ok(
    sidebarSource.includes('const collapseListeners = new Set'),
    'AppSidebar must use a shared listener set to synchronize all components'
  );
  assert.ok(
    sidebarSource.includes('export function setSidebarCollapsed'),
    'AppSidebar must export setSidebarCollapsed'
  );
  assert.ok(
    sidebarSource.includes('export function toggleSidebar'),
    'AppSidebar must export toggleSidebar'
  );
  assert.ok(
    headerSource.includes('onClick={() => setCollapsed(!collapsed)}'),
    'AppHeader toggle button must toggle the shared collapsed state'
  );
  assert.ok(
    sidebarSource.includes('window.addEventListener("rsp:toggle-sidebar"'),
    'AppSidebar must handle rsp:toggle-sidebar event (Ctrl+B shortcut)'
  );
});

// ── 3. Medicine Search Result: Location Display ─────────────────────────────
test('3. Medicine Search Result: Location Display with clear Rack / Box label and visible font', () => {
  assert.ok(
    billingSource.includes('Rack / Box'),
    'Search result must display clear "Rack / Box" header label'
  );
  assert.ok(
    billingSource.includes('text-xs font-semibold bg-blue-50 text-blue-800 border border-blue-200'),
    'Location badge must use readable font and high-contrast styling'
  );
  // Ensure "hidden sm:block" was removed from search result location badge
  const locationOccurrences = billingSource.match(/hidden sm:block text-left px-1 w-20 shrink-0/g);
  assert.strictEqual(locationOccurrences, null, 'Location badge must not be hidden on small screens');
});

// ── 4. Medicine Search Result: Pricing Display & Profit Calculation ─────────
test('4. Medicine Search Result: Pricing shows MRP and purchase rate with profit in green', () => {
  assert.ok(
    billingSource.includes('MRP</span>'),
    'Search result must display MRP prominently'
  );
  assert.ok(
    billingSource.includes('(₹{profitDiff.toFixed(2)} profit)'),
    'Search result must display profit difference in green'
  );
  assert.ok(
    billingSource.includes('Math.max(0, Number(m.mrp) - pRate)'),
    'Search result must calculate profit using actual batch purchase rate'
  );
  // Ensure "/ Strip" was removed from result display
  assert.ok(
    !billingSource.includes('/ {pInfo.packLabel || "Pack"}'),
    'Search result pricing must not append pack label "/ Strip" or "/ Pack"'
  );
});

// ── 5. Batch / Expiry Display Order ─────────────────────────────────────────
test('5. Batch / Expiry Display: Expiry appears first, bold and visible, followed by Batch', () => {
  assert.ok(
    billingSource.includes('EXPIRY: ${formatExpiryDisplay(m.expiry).toUpperCase()}'),
    'Search result exact matches must format Expiry first'
  );
  assert.ok(
    billingSource.includes('BATCH: {m.batch}'),
    'Search result exact matches must format Batch below Expiry'
  );
  assert.ok(
    billingSource.includes('EXPIRY: ${formatExpiryDisplay(it.expiry).toUpperCase()}'),
    'Bill Items table must format Expiry first'
  );
  assert.ok(
    billingSource.includes('BATCH: {it.batch}'),
    'Bill Items table must format Batch below Expiry'
  );
  assert.ok(
    billingSource.includes('EXPIRED:'),
    'Expired batches must clearly indicate EXPIRED'
  );
});

// ── 6. Barcode Scanning – Auto Add & Batch Selection Step ───────────────────
test('6. Barcode Scanning: Auto-add matching medicine, batch selection dialog when multiple batches exist', () => {
  assert.ok(
    billingSource.includes('setBatchSelectMatches(matches)'),
    'Barcode scan with multiple matching batches must trigger batch selection dialog'
  );
  assert.ok(
    billingSource.includes('Select Batch for Scanned Medicine'),
    'Batch selection dialog must be rendered with clear title'
  );
  assert.ok(
    billingSource.includes('onScan(query.trim())'),
    'Enter key in search box with barcode must trigger onScan'
  );
  assert.ok(
    billingSource.includes('qtyInput.focus()'),
    'After adding scanned medicine, quantity input must be immediately focused'
  );
});

// ── 7. Quantity Input – Allow Empty Editing ─────────────────────────────────
test('7. Quantity Input: Supports Backspace / Delete empty temporary editing state', () => {
  assert.ok(
    billingSource.includes('qtyInputs[it.id] !== undefined ? qtyInputs[it.id] : String(it.qty || "")'),
    'Quantity input must read from temporary editing state qtyInputs'
  );
  assert.ok(
    billingSource.includes('val === "" || /^\\d+$/.test(val)'),
    'Quantity input must allow clearing to empty string during editing'
  );
  assert.ok(
    billingSource.includes('updateItemQty(it.id, finalQty)'),
    'Quantity input must commit validated quantity on blur or Enter'
  );
});

// ── 8. Stock Validation & Warning ───────────────────────────────────────────
test('8. Stock Validation: Displays shortage warning and blocks checkout on insufficient stock', () => {
  assert.ok(
    billingSource.includes('it.stock - it.qty'),
    'Shortage must be calculated as stock - entered qty'
  );
  assert.ok(
    billingSource.includes('Shortage: {it.stock - it.qty}'),
    'Shortage must be displayed clearly below the quantity field'
  );
  assert.ok(
    billingSource.includes('border-2 border-red-500 text-red-700 bg-red-50'),
    'Insufficient stock row input must be styled in prominent warning red'
  );
  assert.ok(
    billingSource.includes('validateCheckout'),
    'Billing page must enforce validateCheckout before saving, printing or sending WhatsApp'
  );
  assert.ok(
    billingSource.includes('Cannot complete sale: Insufficient stock'),
    'Checkout must be blocked with an informative error toast when stock is insufficient'
  );
});

