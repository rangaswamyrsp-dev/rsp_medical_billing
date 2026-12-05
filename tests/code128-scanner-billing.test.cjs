/**
 * RSP MediBill – Complete Barcode Generation, Scanner & Supabase Billing Integration Tests
 *
 * Covers all 8 test scenarios from specification:
 *   TEST 1 – Barcode Generation (ACA0002 -> CODE128 -> decodes strictly to ACA0002)
 *   TEST 2 – Physical Scanner (keyboard-wedge input ACA0002 + Enter -> ACARDIS retrieved)
 *   TEST 3 – Billing Integration (scanned medicine populates cart with Name, Code, Batch, Expiry, MRP, Selling Price, GST, HSN, Stock, Pack)
 *   TEST 4 – Repeated Scanning (3x scans -> Qty 3, bounded by available stock)
 *   TEST 5 – Multiple Batches (retrieves all batches in FEFO order without merging/overwriting)
 *   TEST 6 – Invalid Code (XYZ9999 -> status: not_found / Medicine Not Found)
 *   TEST 7 – Tenant Isolation (shop B cannot retrieve shop A code)
 *   TEST 8 – Barcode Printing & Label Design (50x25mm HTML contains only Store Name, CODE128, Medicine Code, Medicine Name; no batch/expiry/MRP/GST/stock)
 */

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

function loadTsModule(relPath, customRequire = {}, cache = new Map()) {
  const fullPath = path.resolve(__dirname, '..', relPath);
  if (cache.has(fullPath)) return cache.get(fullPath).exports;
  const src = fs.readFileSync(fullPath, 'utf8');
  const transpiled = ts.transpileModule(src, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const mod = { exports: {} };
  cache.set(fullPath, mod);
  const fn = new Function('exports', 'require', 'module', '__filename', '__dirname', transpiled.outputText);
  fn(
    mod.exports,
    (id) => {
      if (customRequire[id]) return customRequire[id];
      if (id.startsWith('@/')) {
        const mapped = path.join('src', id.slice(2)) + (id.endsWith('.ts') ? '' : '.ts');
        if (fs.existsSync(path.resolve(__dirname, '..', mapped))) {
          return loadTsModule(mapped, customRequire, cache);
        }
      }
      return require(id);
    },
    mod,
    fullPath,
    path.dirname(fullPath),
  );
  return mod.exports;
}

const code128Mod = loadTsModule('src/lib/code128.ts');
const scannerMod = loadTsModule('src/lib/barcode-scanner.ts');
const barcodeSettingsMod = loadTsModule('src/lib/barcode-settings.ts', {
  '@/lib/code128': code128Mod,
});

// Mock Supabase query builder tracking exact filters (verifies .eq and tenant_id isolation)
function createMockSupabase(rows) {
  const calls = [];
  const supabase = {
    from(table) {
      const filters = [];
      const chain = {
        select(cols) {
          chain._select = cols;
          return chain;
        },
        eq(col, val) {
          filters.push({ op: 'eq', col, val });
          return chain;
        },
        in(col, vals) {
          filters.push({ op: 'in', col, val: vals });
          return chain;
        },
        ilike() {
          throw new Error('Forbidden: ILIKE must not be used for exact barcode lookup');
        },
        or() {
          throw new Error('Forbidden: partial OR search must not be used for exact barcode lookup');
        },
        then(resolve) {
          calls.push({ table, filters: [...filters] });
          const matched = rows.filter((r) =>
            filters.every((f) =>
              f.op === 'eq' ? r[f.col] === f.val : f.val.includes(r[f.col])
            )
          );
          resolve({ data: matched, error: null });
        },
      };
      return chain;
    },
  };
  return { supabase, calls };
}

const SAMPLE_DB_ROWS = [
  {
    id: 'med-aca-b2',
    tenant_id: 'T908675',
    code: 'ACA0002',
    name: 'ACARDIS',
    generic: 'ACARBOSE 50MG',
    company: 'ANAM LABS',
    hsn: '30049099',
    pack: '1x10 Tab',
    batch: 'BATCH002',
    expiry: '2028-05',
    mrp: 106.87,
    cost: 78.0,
    new_rate: 78.0,
    gst: 12,
    stock: 25,
    units: 'Tab',
    rack: 'R01',
    box_no: 'B002',
    min_stock: 10,
    schedule_h: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'med-aca-b1',
    tenant_id: 'T908675',
    code: 'ACA0002',
    name: 'ACARDIS',
    generic: 'ACARBOSE 50MG',
    company: 'ANAM LABS',
    hsn: '30049099',
    pack: '1x10 Tab',
    batch: 'BATCH001',
    expiry: '2027-01',
    mrp: 106.87,
    cost: 76.0,
    new_rate: 76.0,
    gst: 12,
    stock: 10,
    units: 'Tab',
    rack: 'R01',
    box_no: 'B001',
    min_stock: 10,
    schedule_h: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
  {
    id: 'med-other-shop',
    tenant_id: 'T721964',
    code: 'SHV0099',
    name: 'SHIVA SPECIAL',
    company: 'CIPLA',
    hsn: '3004',
    pack: '10 Tab',
    batch: 'SH1',
    expiry: '2027-09',
    mrp: 50,
    cost: 30,
    gst: 12,
    stock: 40,
    min_stock: 5,
    schedule_h: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  },
];

// ── TEST 1: Barcode Generation & Decoding ────────────────────────────────────
test('TEST 1: ACA0002 encodes to CODE128 with quiet zones and decodes strictly to ACA0002', () => {
  const mods = code128Mod.code128b('ACA0002');
  assert.equal(code128Mod.decodeCode128b(mods), 'ACA0002');

  const svgRects = code128Mod.code128Rects('ACA0002', 260, 64);
  assert.ok(svgRects.includes('fill="#ffffff"'), 'Must render white background & quiet zones');
  assert.ok(svgRects.includes('fill="#000000"'), 'Must render black barcode bars');

  const layout = code128Mod.code128Layout('ACA0002', 260);
  assert.ok(layout.quietWidth > 0, 'Must reserve 10X quiet zones on left and right');

  const decodedFromSvg = code128Mod.decodeCode128Svg(svgRects);
  assert.equal(decodedFromSvg, 'ACA0002', 'Rendered SVG rects must decode strictly back to ACA0002');

  // Same medicine code always produces identical deterministic barcode
  const svgRectsSecondRun = code128Mod.code128Rects('ACA0002', 260, 64);
  assert.equal(svgRects, svgRectsSecondRun, 'Repeated generation must be deterministic');
});

// ── Price / Stock / Batch Invariance ─────────────────────────────────────────
test('TEST 1b: Changing MRP, stock, or batch does not change the barcode value', () => {
  const labelA = barcodeSettingsMod.buildSingleLabelHtml(
    { id: '1', code: 'ACA0002', name: 'ACARDIS', batch: 'B1', expiry: '2027-01', mrp: 100, gst: 12, stock: 10 },
    barcodeSettingsMod.DEFAULT_BARCODE_LABEL_SETTINGS,
    'ANAM MEDICALS'
  );
  const labelB = barcodeSettingsMod.buildSingleLabelHtml(
    { id: '1', code: 'ACA0002', name: 'ACARDIS', batch: 'B999', expiry: '2029-12', mrp: 250, gst: 12, stock: 500 },
    barcodeSettingsMod.DEFAULT_BARCODE_LABEL_SETTINGS,
    'ANAM MEDICALS'
  );
  assert.equal(code128Mod.decodeCode128Svg(labelA), 'ACA0002');
  assert.equal(code128Mod.decodeCode128Svg(labelB), 'ACA0002');
  const svgA = labelA.match(/<svg[\s\S]*?<\/svg>/)?.[0];
  const svgB = labelB.match(/<svg[\s\S]*?<\/svg>/)?.[0];
  assert.ok(svgA && svgB, 'Both labels must include CODE128 SVG');
  assert.equal(svgA, svgB, 'CODE128 barcode SVG must remain identical when batch, price, or stock changes');
});

// ── TEST 2: Physical Keyboard-Wedge Scanner Input Capture ────────────────────
test('TEST 2: Keyboard-wedge listener captures ACA0002 + Enter and ignores normal inputs/shortcuts', () => {
  const captured = [];
  const listener = scannerMod.createKeyboardWedgeListener((code) => captured.push(code));

  const nonEditableTarget = { tagName: 'BODY', isContentEditable: false };
  const makeEvent = (key, target = nonEditableTarget, extras = {}) => ({
    key,
    target,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    defaultPrevented: false,
    preventDefault() { this.defaultPrevented = true; },
    stopPropagation() {},
    ...extras,
  });

  // Simulate physical USB scanner sending ACA0002 + Enter
  for (const ch of 'ACA0002') {
    listener.handleKeyDown(makeEvent(ch));
  }
  listener.handleKeyDown(makeEvent('Enter'));
  assert.deepEqual(captured, ['ACA0002']);

  // Normal typing inside an INPUT or TEXTAREA must NOT be intercepted
  const inputTarget = { tagName: 'INPUT', isContentEditable: false };
  for (const ch of 'XYZ1234') {
    listener.handleKeyDown(makeEvent(ch, inputTarget));
  }
  listener.handleKeyDown(makeEvent('Enter', inputTarget));
  assert.deepEqual(captured, ['ACA0002'], 'Must not intercept normal form/search input');

  // Ctrl+B or F2 shortcuts must NOT enter scanner buffer
  listener.handleKeyDown(makeEvent('b', nonEditableTarget, { ctrlKey: true }));
  listener.handleKeyDown(makeEvent('F2', nonEditableTarget));
  listener.handleKeyDown(makeEvent('Enter', nonEditableTarget));
  assert.deepEqual(captured, ['ACA0002']);

  // Invalid URL/JSON payload rejected by validation
  assert.equal(scannerMod.validateScannedBarcode('/medicine-lookup?med=ACA0002').valid, false);
  assert.equal(scannerMod.validateScannedBarcode('{"code":"ACA0002"}').valid, false);
  assert.equal(scannerMod.validateScannedBarcode('ACA0002').valid, true);
});

// ── TEST 3, 5, 6, 7: Supabase Exact Lookup, Multi-Batch FEFO, Invalid Code, Tenant Isolation ──
test('TEST 3/5/6/7: Exact Supabase lookup retrieves ACARDIS batches in FEFO order, rejects XYZ9999 & isolates tenants', async () => {
  const mock = createMockSupabase(SAMPLE_DB_ROWS);
  const medSb = loadTsModule('src/lib/medicines-supabase.ts', {
    '@/lib/supabase': { supabase: mock.supabase },
    '@/lib/shop-auth-supabase': {
      ensureShopSupabaseSession: async () => ({ ok: true }),
    },
  });

  // TEST 3 & 5: Exact lookup for ACA0002 on T908675
  const res = await medSb.sb_lookupMedicinesByCode('T908675', 'ACA0002');
  assert.equal(res.status, 'ok');
  assert.equal(res.medicines.length, 2, 'Must return both batches without merging');
  assert.equal(res.medicines[0].name, 'ACARDIS');
  assert.equal(res.medicines[0].code, 'ACA0002');
  assert.equal(res.medicines[0].batch, 'BATCH001', 'FEFO: earliest expiry 2027-01 must be first');
  assert.equal(res.medicines[0].stock, 10);
  assert.equal(res.medicines[1].batch, 'BATCH002', 'Second batch 2028-05 preserved');
  assert.equal(res.medicines[1].stock, 25);
  assert.equal(res.medicines[0].hsn, '30049099');
  assert.equal(res.medicines[0].gst, 12);
  assert.equal(res.medicines[0].pack, 10);
  assert.equal(res.medicines[0].mrp, 106.87);

  // Verify query used exact .eq filters on tenant_id and code
  assert.deepEqual(mock.calls[0].filters, [
    { op: 'eq', col: 'tenant_id', val: 'T908675' },
    { op: 'eq', col: 'code', val: 'ACA0002' },
  ]);

  // TEST 6: Invalid/unknown code XYZ9999 -> not_found
  const notFound = await medSb.sb_lookupMedicinesByCode('T908675', 'XYZ9999');
  assert.equal(notFound.status, 'not_found');
  assert.equal(notFound.medicines.length, 0);

  // TEST 7: Cross-tenant isolation (Anam T908675 scanning Shiva SHV0099 -> not_found)
  const crossTenant = await medSb.sb_lookupMedicinesByCode('T908675', 'SHV0099');
  assert.equal(crossTenant.status, 'not_found');
  assert.equal(crossTenant.medicines.length, 0);

  // Missing tenant -> unauthorized
  const unauth = await medSb.sb_lookupMedicinesByCode('', 'ACA0002');
  assert.equal(unauth.status, 'unauthorized');
});

// ── TEST 4: Billing Integration & Repeated Scanning Source Checks ──────────────
test('TEST 4: Billing cart repeated scanning, stock validation, and populated fields wired properly', () => {
  const billingSrc = fs.readFileSync(path.resolve(__dirname, '../src/routes/_app/index.tsx'), 'utf8');
  assert.ok(billingSrc.includes('sb_lookupMedicinesByCode'), 'Billing must perform exact Supabase lookup on scan');
  assert.ok(billingSrc.includes('Medicine Not Found'), 'Billing must show Medicine Not Found error toast');
  assert.ok(billingSrc.includes('Insufficient stock for'), 'Billing must validate stock before incrementing scanned qty');
  assert.ok(billingSrc.includes('No available stock for'), 'Billing must block/warn on zero-stock scan');
  assert.ok(billingSrc.includes('FEFO Recommended'), 'Multi-batch modal must surface FEFO recommendation');
  assert.ok(billingSrc.includes('fromScan: true'), 'Scanned items must increment qty and keep focus in scan/search bar');
  assert.ok(billingSrc.includes('filterSearchMedicines'), 'Billing search bar must use exact-ID + partial-name smart search');
  assert.ok(billingSrc.includes('resolveBatchScanDecision'), 'Billing scan must route through batch selection decision engine');
});

// ── TEST 9: Smart Search & Batch Selection Rules (all 7 scenarios) ───────────
test('TEST 9: Smart search (partial name + exact ID), batch rules, no-batch handling & repeated scan stock validation', () => {
  const isExpiredFn = (exp) => {
    if (!exp) return false;
    const [y, m] = exp.split('-').map(Number);
    const now = new Date();
    return y < now.getFullYear() || (y === now.getFullYear() && m < now.getMonth() + 1);
  };

  const inventory = [
    { id: 'r1', code: 'ACA0002', name: 'ACARDIS', batch: 'B1', expiry: '2028-01', mrp: 106.87, stock: 5, gst: 12 },
    { id: 'r2', code: 'ACA0002', name: 'ACARDIS', batch: 'B2', expiry: '2029-05', mrp: 110, stock: 12, gst: 12 },
    { id: 'r3', code: 'ACA0002', name: 'ACARDIS', batch: 'B_EXP', expiry: '2020-01', mrp: 90, stock: 10, gst: 12 },
    { id: 'r4', code: 'ACA0002', name: 'ACARDIS', batch: 'B_ZERO', expiry: '2029-01', mrp: 105, stock: 0, gst: 12 },
    { id: 'r5', code: 'PAR0001', name: 'PARACETAMOL 500', batch: 'P1', expiry: '2028-11', mrp: 20, stock: 3, gst: 5 },
    { id: 'r6', code: 'NOB0001', name: 'SYRUP NO BATCH SINGLE', batch: '', expiry: '2028-10', mrp: 60, stock: 8, gst: 12 },
    { id: 'r7', code: 'NOB0002', name: 'DROPS NO BATCH MULTI', batch: '', expiry: '2028-02', mrp: 45, stock: 4, gst: 12 },
    { id: 'r8', code: 'NOB0002', name: 'DROPS NO BATCH MULTI', batch: '', expiry: '2029-03', mrp: 48, stock: 6, gst: 12 },
  ];

  // 1. Search by Medicine Name (partial match)
  const byPartialName = scannerMod.filterSearchMedicines(inventory, 'ACAR');
  assert.equal(byPartialName.length, 4);
  assert.ok(byPartialName.every((m) => m.name === 'ACARDIS'));

  // 2. Search by Medicine ID (exact match; partial ID must NOT match by code)
  const byExactId = scannerMod.filterSearchMedicines(inventory, 'ACA0002');
  assert.equal(byExactId.length, 4);
  const byPartialId = scannerMod.filterSearchMedicines(inventory, 'ACA0');
  assert.equal(byPartialId.length, 0, 'Partial Medicine ID must not falsely match code');

  // 4. Single eligible batch -> auto_add with no popup
  const singleRes = scannerMod.resolveBatchScanDecision([inventory[4]], [], isExpiredFn);
  assert.equal(singleRes.action, 'auto_add');
  assert.equal(singleRes.medicine.id, 'r5');
  assert.equal(singleRes.isIncrement, false);

  // 5. Multiple batches -> excludes expired (B_EXP) & zero-stock (B_ZERO)
  const multiRes = scannerMod.resolveBatchScanDecision(inventory.slice(0, 4), [], isExpiredFn);
  assert.equal(multiRes.action, 'select_batch');
  assert.deepEqual(
    multiRes.availableBatches.map((b) => b.id),
    ['r1', 'r2'],
    'Must exclude expired and zero-stock batches from selection list'
  );

  // 6a. Medicine without batch number (single record) -> auto_add
  const noBatchSingle = scannerMod.resolveBatchScanDecision([inventory[5]], [], isExpiredFn);
  assert.equal(noBatchSingle.action, 'auto_add');
  assert.equal(noBatchSingle.medicine.id, 'r6');

  // 6b. Medicine without batch number (multiple records) -> select_batch
  const noBatchMulti = scannerMod.resolveBatchScanDecision([inventory[6], inventory[7]], [], isExpiredFn);
  assert.equal(noBatchMulti.action, 'select_batch');
  assert.deepEqual(noBatchMulti.availableBatches.map((b) => b.id), ['r7', 'r8']);

  // 7. Repeated scanning & stock validation
  const repeatOk = scannerMod.resolveBatchScanDecision([inventory[4]], [{ id: 'r5', qty: 2 }], isExpiredFn);
  assert.equal(repeatOk.action, 'auto_add');
  assert.equal(repeatOk.isIncrement, true);

  const repeatOver = scannerMod.resolveBatchScanDecision([inventory[4]], [{ id: 'r5', qty: 3 }], isExpiredFn);
  assert.equal(repeatOver.action, 'stock_limit');
  assert.equal(repeatOver.available, 3);

  // Repeat scan on multi-batch medicine increments active cart batch, then offers remaining batch on limit
  const multiRepeatOk = scannerMod.resolveBatchScanDecision(inventory.slice(0, 4), [{ id: 'r1', qty: 4 }], isExpiredFn);
  assert.equal(multiRepeatOk.action, 'auto_add');
  assert.equal(multiRepeatOk.medicine.id, 'r1');

  const multiRepeatMax = scannerMod.resolveBatchScanDecision(inventory.slice(0, 4), [{ id: 'r1', qty: 5 }], isExpiredFn);
  assert.equal(multiRepeatMax.action, 'stock_limit');
  assert.deepEqual(multiRepeatMax.alternatives.map((b) => b.id), ['r2']);
});

// ── TEST 10: >1,000-Row Paginated Fetch, rowToMedicine Mapping & Module-Wide Exact ID Search ──
test('TEST 10: Paginated sb_fetchMedicines (>1000 rows), rowToMedicine medicine_id mapping & Inventory/module consistency', async () => {
  // Generate 1,350 rows for tenant T908675 and 50 rows for tenant T721964
  const largeDataset = Array.from({ length: 1350 }, (_, idx) => ({
    id: `row-${idx + 1}`,
    tenant_id: 'T908675',
    code: idx === 1200 ? 'ACA0002' : `MED${String(idx + 1).padStart(4, '0')}`,
    medicine_id: idx === 1300 ? 'M1301' : null,
    name: idx === 1200 ? 'ACARDIS' : `MEDICINE ${idx + 1}`,
    generic: 'COMP',
    company: 'CIPLA',
    hsn: '3004',
    pack: '10 Tab',
    batch: `B${idx + 1}`,
    expiry: '2028-06',
    mrp: 50,
    cost: 30,
    new_rate: 30,
    gst: 12,
    stock: 20,
    units: 'Tab',
    rack: 'R01',
    box_no: 'B001',
    min_stock: 5,
    schedule_h: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  }));
  largeDataset.push({
    id: 'other-1',
    tenant_id: 'T721964',
    code: 'ACA0002',
    medicine_id: null,
    name: 'OTHER SHOP MED',
    generic: 'COMP',
    company: 'SUN',
    hsn: '3004',
    pack: '10 Tab',
    batch: 'OTH1',
    expiry: '2028-06',
    mrp: 99,
    cost: 60,
    new_rate: 60,
    gst: 12,
    stock: 15,
    units: 'Tab',
    rack: 'R02',
    box_no: 'B002',
    min_stock: 5,
    schedule_h: false,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-01-01T00:00:00Z',
  });

  const rangeCalls = [];
  const pagedSupabase = {
    from() {
      const filters = [];
      let rFrom = 0;
      let rTo = 999;
      const chain = {
        select() { return chain; },
        eq(col, val) { filters.push({ col, val }); return chain; },
        order() { return chain; },
        range(from, to) { rFrom = from; rTo = to; return chain; },
        then(resolve) {
          rangeCalls.push({ rFrom, rTo, filters: [...filters] });
          const filtered = largeDataset.filter((row) => filters.every((f) => row[f.col] === f.val));
          resolve({ data: filtered.slice(rFrom, rTo + 1), error: null });
        },
      };
      return chain;
    },
  };

  const medSb = loadTsModule('src/lib/medicines-supabase.ts', {
    '@/lib/supabase': { supabase: pagedSupabase },
    '@/lib/shop-auth-supabase': { ensureShopSupabaseSession: async () => ({ ok: true }) },
  });

  const fetched = await medSb.sb_fetchMedicines('T908675');
  assert.equal(fetched.error, null);
  assert.equal(fetched.medicines.length, 1350, 'Must fetch all rows past 1,000-row Supabase cap and isolate tenant');
  assert.equal(rangeCalls.length, 2, 'Must paginate in 1,000-row chunks');
  assert.equal(fetched.medicines[1200].code, 'ACA0002');
  assert.equal(fetched.medicines[1300].medicineId, 'M1301');

  // Verify Inventory extra-field search finds ACA0002 (beyond row 1000) & partial Name/Batch/MFR/HSN
  const invExact = scannerMod.filterSearchMedicines(fetched.medicines, 'ACA0002', { includeExtraFields: true });
  assert.equal(invExact.length, 1);
  assert.equal(invExact[0].name, 'ACARDIS');
  assert.equal(
    scannerMod.filterSearchMedicines(fetched.medicines, 'ACA0', { includeExtraFields: true }).length,
    0,
    'Partial ID ACA0 must not match in Inventory either'
  );
  assert.equal(
    scannerMod.filterSearchMedicines(fetched.medicines, 'ACAR', { includeExtraFields: true })[0].code,
    'ACA0002'
  );

  // Source-level verification that all affected modules wire shared search & no synthetic M-ID fallback remains
  const filesToCheck = [
    'src/routes/_app/inventory.tsx',
    'src/routes/_app/medicines.tsx',
    'src/routes/_app/audit-inventory.tsx',
    'src/routes/_app/stock-adjustments.tsx',
    'src/routes/_app/barcode.tsx',
    'src/routes/_app/qr.tsx',
    'src/components/medicines/MedicineDataEntryView.tsx',
  ];
  for (const rel of filesToCheck) {
    const content = fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');
    assert.ok(content.includes('filterSearchMedicines'), `${rel} must use shared filterSearchMedicines`);
  }
  const medicinesSrc = fs.readFileSync(path.resolve(__dirname, '../src/routes/_app/medicines.tsx'), 'utf8');
  assert.ok(!medicinesSrc.includes('m.code || `M${m.id.replace'), 'Synthetic M-ID fallback must be removed');
  const invSrc = fs.readFileSync(path.resolve(__dirname, '../src/routes/_app/inventory.tsx'), 'utf8');
  assert.ok(invSrc.includes('sb_lookupMedicinesByCode') && invSrc.includes('sb_searchMedicines'), 'Inventory must support scanner lookup & Supabase search fallback');
});

// ── TEST 8: Dynamic Label Layout, Mandatory Medicine ID & Element Toggles ────
test('TEST 8: 50x25mm dynamic label toggles elements cleanly, keeps Medicine ID mandatory, and encodes ONLY Medicine ID', () => {
  const medA = {
    id: '1',
    code: 'ACA0002',
    name: 'ACARDIS PLUS EXTRA LONG FORMULATION TABLET 500MG',
    batch: 'BATCH001',
    expiry: '2027-01',
    mrp: 106.87,
    gst: 12,
    stock: 10,
    pack: '1x10 Tab',
  };
  const medB = {
    id: '2',
    code: 'PAR0001',
    name: 'PARACETAMOL 500',
    batch: 'PCM99',
    expiry: '2028-01',
    mrp: 24.5,
    gst: 5,
    stock: 50,
    pack: '10 Tab',
  };

  // Scenario 1: Store Name ON, Batch/Expiry/MRP/Pack/GST OFF, Medicine ID ON, Medicine Name ON
  const htmlScenario1 = barcodeSettingsMod.buildSingleLabelHtml(
    medA,
    {
      ...barcodeSettingsMod.DEFAULT_BARCODE_LABEL_SETTINGS,
      showStoreName: true,
      showBatch: false,
      showExpiry: false,
      showMrp: false,
      showPacking: false,
      showGst: false,
      showCodeText: false, // Even if caller passes false, Medicine ID remains mandatory
      showMedicineName: true,
    },
    'ANAM MEDICALS'
  );
  assert.ok(htmlScenario1.includes('ANAM MEDICALS'));
  assert.ok(htmlScenario1.includes('ACA0002'), 'Medicine ID must always be visible');
  assert.ok(htmlScenario1.includes('ACARDIS PLUS EXTRA LONG FORMULATION TABLET 500MG'));
  assert.ok(htmlScenario1.includes('lbl-name truncate'), 'Long medicine name must use truncation class');
  assert.ok(!htmlScenario1.includes('BATCH001'), 'Disabled Batch must be completely absent');
  assert.ok(!htmlScenario1.includes('2027-01'), 'Disabled Expiry must be completely absent');
  assert.ok(!htmlScenario1.includes('106.87'), 'Disabled MRP must be completely absent');
  assert.ok(!htmlScenario1.includes('1x10'), 'Disabled Pack must be completely absent');
  assert.ok(!htmlScenario1.includes('GST:12%'), 'Disabled GST must be completely absent');
  assert.equal(code128Mod.decodeCode128Svg(htmlScenario1), 'ACA0002');

  // Scenario 2: All 8 elements enabled
  const htmlScenario2 = barcodeSettingsMod.buildSingleLabelHtml(
    medB,
    {
      ...barcodeSettingsMod.DEFAULT_BARCODE_LABEL_SETTINGS,
      showStoreName: true,
      showBatch: true,
      showExpiry: true,
      showMrp: true,
      showPacking: true,
      showGst: true,
      showCodeText: true,
      showMedicineName: true,
    },
    'ANAM MEDICALS'
  );
  assert.ok(htmlScenario2.includes('ANAM MEDICALS'));
  assert.ok(htmlScenario2.includes('B:PCM99'));
  assert.ok(htmlScenario2.includes('EXP:2028-01'));
  assert.ok(htmlScenario2.includes('PAR0001'));
  assert.ok(htmlScenario2.includes('PARACETAMOL 500'));
  assert.ok(htmlScenario2.includes('MRP ₹24.50'));
  assert.ok(htmlScenario2.includes('PK:10 Tab'));
  assert.ok(htmlScenario2.includes('GST:5%'));
  assert.ok(htmlScenario2.includes('width:50mm; height:25mm;'));
  assert.equal(code128Mod.decodeCode128Svg(htmlScenario2), 'PAR0001', 'Barcode must encode ONLY Medicine ID even with all fields ON');

  // Scenario 3: Only Store Name and Medicine ID enabled — zero secondary/meta DOM containers
  const htmlScenario3 = barcodeSettingsMod.buildSingleLabelHtml(
    medA,
    {
      ...barcodeSettingsMod.DEFAULT_BARCODE_LABEL_SETTINGS,
      showStoreName: true,
      showBatch: false,
      showExpiry: false,
      showMrp: false,
      showPacking: false,
      showGst: false,
      showMedicineName: false,
      showCodeText: true,
    },
    'ANAM MEDICALS'
  );
  assert.ok(htmlScenario3.includes('ANAM MEDICALS'));
  assert.ok(htmlScenario3.includes('ACA0002'));
  assert.ok(!htmlScenario3.includes('lbl-name'), 'Medicine Name container must consume zero space when OFF');
  assert.ok(!htmlScenario3.includes('lbl-meta'), 'Meta lines must consume zero space when OFF');
  assert.equal(code128Mod.decodeCode128Svg(htmlScenario3), 'ACA0002');
});
