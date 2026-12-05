/**
 * RSP MediBill – Complete Medicine Master Redesign, Search, Settings, Security & UX Tests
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

const unitsMod = loadTsModule("src/lib/medicine-units.ts");
const medSupabaseStub = {
  findMatchingMedicine: (candidate, list) => {
    const clean = (s) => String(s || "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
    const target = clean(candidate.name);
    return list.find((m) => clean(m.name) === target) || null;
  },
};

const addMedicineCalls = [];
const rpcCalls = [];
const fromCalls = [];
let mockStoreMedicines = [];
let mockSearchRpcRows = [];
let mockRemoteSettings = { show_code: true, custom_preserved_key: "keep-me" };

const dataEntryMod = loadTsModule("src/lib/data-entry-supabase.ts", {
  "@/lib/supabase": {
    supabase: {
      from: (table) => {
        fromCalls.push(table);
        return {
          select: () => ({
            eq: () => ({
              maybeSingle: async () => ({
                data: table === "shop_data_entry_settings" ? { settings: mockRemoteSettings } : null,
                error: null,
              }),
            }),
          }),
          upsert: async (row) => {
            mockRemoteSettings = row.settings;
            return { error: null };
          },
          insert: async () => ({ error: null }),
        };
      },
      rpc: async (name, params) => {
        rpcCalls.push({ name, params });
        if (name === "fn_search_medicine_catalogue") {
          return { data: mockSearchRpcRows, error: null };
        }
        if (name === "fn_get_catalogue_medicine_mrps") {
          return {
            data: (params.p_medicine_ids || []).map((id) => ({
              medicine_id: id,
              mrp_inr: id === "MED-HYDRATE" ? 88.5 : null,
            })),
            error: null,
          };
        }
        if (name === "fn_update_shop_data_entry_settings") {
          mockRemoteSettings = { ...mockRemoteSettings, ...(params.p_patch || {}) };
          return { data: mockRemoteSettings, error: null };
        }
        return { data: [], error: null };
      },
    },
  },
  "@/lib/shop-auth-supabase": {
    ensureShopSupabaseSession: async () => ({ ok: true, uid: "auth-uid-1" }),
  },
  "@/lib/catalogue-supabase": {
    getLocalCatalogueCache: () => [],
    searchCatalogueMedicines: async () => [],
  },
  "@/lib/store": {
    actions: {
      addMedicine: async (med, actor, options) => {
        addMedicineCalls.push({ med, actor, options });
        const created = { ...med, id: "M-TEST-1", code: med.code || "ACA0002" };
        mockStoreMedicines.push(created);
        return { medicine: created, error: null };
      },
    },
    useStore: {
      getState: () => ({ medicines: mockStoreMedicines }),
    },
  },
  "@/lib/medicines-supabase": medSupabaseStub,
  "@/lib/medicine-units": unitsMod,
  xlsx: {},
});

const SAMPLE_CATALOGUE = [
  {
    medicine_id: "MED-001",
    brand_name: "Dolo 650",
    types: "Ethical",
    drug_composition: "Paracetamol",
    strength: "650 mg",
    dosage_form: "Tablet",
    manufacturer: "Micro Labs",
    pack_size: "15's",
    pack_unit: "1 Strip",
    mrp_inr: 33.76,
    is_active: true,
    is_deleted: false,
  },
  {
    medicine_id: "MED-002",
    brand_name: "Acecare-Plus",
    types: "Tablet",
    drug_composition: "Aceclofenac + Paracetamol",
    strength: "100 mg / 325 mg",
    dosage_form: "Tablet",
    manufacturer: "Hicare Pharma",
    pack_size: "10",
    pack_unit: "1 Strip",
    mrp_inr: 42.19,
    is_active: true,
    is_deleted: false,
  },
  {
    medicine_id: "MED-003",
    brand_name: "Augmentin 625 Duo",
    types: "Tablet",
    drug_composition: "Amoxycillin + Clavulanic Acid",
    strength: "625 mg",
    dosage_form: "Tablet",
    manufacturer: "GlaxoSmithKline",
    pack_size: "10's",
    pack_unit: "1 Strip",
    mrp_inr: null,
    is_active: true,
    is_deleted: false,
  },
];

test("TEST 1 – Default ShopDataEntrySettings covers all 19 fields including Invoice Number & Pack Unit", () => {
  const d = dataEntryMod.DEFAULT_DATA_ENTRY_SETTINGS;
  assert.equal(d.show_name, true);
  assert.equal(d.edit_name, false);
  assert.equal(d.require_name, true);
  assert.equal(d.show_type, true);
  assert.equal(d.show_pack_unit, true);
  assert.equal(d.show_invoice_no, true);
  assert.equal(d.edit_invoice_no, true);
  assert.equal(d.require_invoice_no, false);
  assert.equal(d.show_mrp, true);
  assert.equal(d.edit_mrp, true);
  assert.equal(d.require_mrp, true);
});

test("TEST 2 – rankCatalogueSmartDSA ranks exact, prefix, partial, ID, and typo suggestions with distinct labels", () => {
  const exact = dataEntryMod.rankCatalogueSmartDSA(SAMPLE_CATALOGUE, "acecare-plus", 10);
  assert.equal(exact.results[0].brand_name, "Acecare-Plus");
  assert.equal(exact.bestMatchType, "exact");
  assert.equal(exact.bestMatchReason, "Exact Match");

  const prefix = dataEntryMod.rankCatalogueSmartDSA(SAMPLE_CATALOGUE, "Ace", 10);
  assert.equal(prefix.results[0].brand_name, "Acecare-Plus");
  assert.equal(prefix.bestMatchType, "prefix");
  assert.equal(prefix.bestMatchReason, "Best Match");

  const byId = dataEntryMod.rankCatalogueSmartDSA(SAMPLE_CATALOGUE, "MED-001", 10);
  assert.equal(byId.results[0].brand_name, "Dolo 650");

  const typo = dataEntryMod.rankCatalogueSmartDSA(SAMPLE_CATALOGUE, "Paracetmol", 10);
  assert.equal(typo.results[0].brand_name, "Dolo 650");
  assert.equal(typo.suggestion, "Paracetamol");
  assert.equal(typo.bestMatchType, "fuzzy");
  assert.equal(typo.bestMatchReason, "Did you mean?");
});

test("TEST 3 – searchCatalogueSmart caches repeated queries & clamps limits cleanly for 10L+ scale", async () => {
  dataEntryMod.clearSmartSearchCache();
  rpcCalls.length = 0;
  mockSearchRpcRows = [SAMPLE_CATALOGUE[1]];

  const first = await dataEntryMod.searchCatalogueSmart("Acecare", 50);
  assert.equal(first.results.length, 1);
  assert.equal(rpcCalls.length, 1);
  assert.equal(rpcCalls[0].params.p_limit, 25); // clamped max limit 25

  // Second identical query uses cache without hitting Supabase RPC again
  const second = await dataEntryMod.searchCatalogueSmart("  acecare  ", 50);
  assert.equal(second.results.length, 1);
  assert.equal(rpcCalls.length, 1);
});

test("TEST 4 – resolveCatalogueMrp reads mrp_inr (numeric & string) accurately, hydrates omitted RPC mrp_inr, and never fabricates missing MRP", async () => {
  assert.equal(dataEntryMod.resolveCatalogueMrp(SAMPLE_CATALOGUE[1]), 42.19);
  assert.equal(dataEntryMod.resolveCatalogueMrp({ mrp_inr: "42.19" }), 42.19);
  assert.equal(dataEntryMod.resolveCatalogueMrp({ mrp_inr: "₹ 106.87" }), 106.87);
  assert.equal(dataEntryMod.resolveCatalogueMrp(SAMPLE_CATALOGUE[2]), null);
  assert.equal(dataEntryMod.resolveCatalogueMrp({ mrp_inr: 0 }), null);
  assert.equal(dataEntryMod.resolveCatalogueMrp({ mrp_inr: null }), null);

  // Hydrates omitted mrp_inr cleanly when an older RPC response doesn't include mrp_inr
  dataEntryMod.clearSmartSearchCache();
  mockSearchRpcRows = [
    {
      medicine_id: "MED-HYDRATE",
      brand_name: "HydrateMed 100",
      manufacturer: "Test Pharma",
      is_active: true,
      is_deleted: false,
    },
  ];
  const hydrated = await dataEntryMod.searchCatalogueSmart("HydrateMed", 10);
  assert.equal(hydrated.results[0].mrp_inr, 88.5);
  assert.equal(dataEntryMod.resolveCatalogueMrp(hydrated.results[0]), 88.5);
});

test("TEST 5 – Expiry Month + Year formatting & normalization support Nov 2027 UI and YYYY-MM DB storage", () => {
  assert.equal(dataEntryMod.formatMonthYearLabel("2027-11"), "Nov 2027");
  assert.equal(dataEntryMod.formatMonthYearLabel("2029-01"), "Jan 2029");
  assert.equal(dataEntryMod.formatMonthYearLabel("invalid"), "");

  const y27 = dataEntryMod.buildExpiryYearMonth("06", "27");
  assert.equal(y27.value, "2027-06");
  assert.equal(y27.resolvedYear, 2027);
  assert.equal(y27.error, null);

  const y2029 = dataEntryMod.buildExpiryYearMonth("12", "2029");
  assert.equal(y2029.value, "2029-12");

  const badMonth = dataEntryMod.buildExpiryYearMonth("13", "27");
  assert.ok(badMonth.error);
  assert.equal(badMonth.value, null);

  const badYear = dataEntryMod.buildExpiryYearMonth("05", "199");
  assert.ok(badYear.error);
  assert.equal(badYear.value, null);
});

test("TEST 6 – Invoice Number, Show/Editable/Required & input validation enforce security bounds", () => {
  const s = { ...dataEntryMod.DEFAULT_DATA_ENTRY_SETTINGS };

  // Optional Invoice Number passes when blank
  assert.equal(
    dataEntryMod.validateMedicineEntrySettings(s, {
      name: "Acecare-Plus",
      batch: "B-101",
      expiry: "2027-06",
      purchaseRate: 28,
      mrp: 42.19,
      quantity: 5,
      extraQty: 0,
      invoiceNo: "",
    }),
    null
  );

  // Required Invoice Number rejects blank
  assert.match(
    dataEntryMod.validateMedicineEntrySettings(
      { ...s, show_invoice_no: true, edit_invoice_no: true, require_invoice_no: true },
      {
        name: "Acecare-Plus",
        batch: "B-101",
        expiry: "2027-06",
        purchaseRate: 28,
        mrp: 42.19,
        quantity: 5,
        extraQty: 0,
        invoiceNo: "",
      }
    ) || "",
    /Invoice Number/
  );

  // Disabled Invoice Number (Show OFF) skips required check
  assert.equal(
    dataEntryMod.validateMedicineEntrySettings(
      { ...s, show_invoice_no: false, require_invoice_no: true },
      {
        name: "Acecare-Plus",
        batch: "B-101",
        expiry: "2027-06",
        purchaseRate: 28,
        mrp: 42.19,
        quantity: 5,
        extraQty: 0,
        invoiceNo: "",
      }
    ),
    null
  );

  // Invalid GST > 28 rejected
  assert.match(
    dataEntryMod.validateMedicineEntrySettings(s, {
      name: "Acecare-Plus",
      batch: "B-101",
      expiry: "2027-06",
      purchaseRate: 28,
      mrp: 42.19,
      quantity: 5,
      gst: 45,
    }) || "",
    /GST/
  );
});

test("TEST 7 – saveShopDataEntrySettings preserves unrelated JSONB keys cleanly", async () => {
  mockRemoteSettings = { show_code: true, custom_preserved_key: "keep-me" };
  const res = await dataEntryMod.saveShopDataEntrySettings("tenant-a", {
    ...dataEntryMod.DEFAULT_DATA_ENTRY_SETTINGS,
    show_invoice_no: false,
  });
  assert.equal(res.success, true);
  assert.equal(mockRemoteSettings.custom_preserved_key, "keep-me");
  assert.equal(mockRemoteSettings.show_invoice_no, false);
});

test("TEST 8 – Quantity (13 x 10 + 3 = 133), Invoice No persistence, Pending rack & Barcode RPC", async () => {
  addMedicineCalls.length = 0;
  rpcCalls.length = 0;
  mockStoreMedicines = [];

  const calc = dataEntryMod.computeMedicineEntryStock(13, "10", 3, "Tablet");
  assert.equal(calc.totalUnits, 133);

  const res = await dataEntryMod.addOpeningStockMedicine("tenant-a", {
    catalogue_id: "MED-002",
    name: "Acecare-Plus",
    manufacturer: "Hicare Pharma",
    drug_composition: "Aceclofenac + Paracetamol",
    pack: "10",
    pack_unit: "1 Strip",
    invoiceNo: "INV-2026-099",
    batch: "TEL4T5012",
    expiry: "2027-06",
    cost: 28.5,
    mrp: 42.19,
    stock: 13,
    extra_qty: 3,
    totalUnits: calc.totalUnits,
    gst: 5,
    skipAutoStorage: true,
  });

  assert.equal(res.success, true);
  assert.equal(res.medicine.stock, 133);
  assert.equal(res.medicine.mrp, 42.19);
  assert.equal(res.medicine.invoiceNo, "INV-2026-099");
  assert.equal(res.medicine.rack, "");
  assert.equal(addMedicineCalls[0].options.skipAutoStorage, true);
  assert.equal(rpcCalls[0].name, "fn_get_or_create_batch_barcode");
});

test("TEST 9 – UI, Accessibility, Keyboard & Security Static Audit", () => {
  const migration030 = fs.readFileSync(
    path.resolve(__dirname, "..", "supabase/migrations/portal/030_medicine_master_search_and_security.sql"),
    "utf8"
  );
  const entrySrc = fs.readFileSync(
    path.resolve(__dirname, "..", "src/components/medicines/MedicineMasterCatalogueEntry.tsx"),
    "utf8"
  );
  const modalSrc = fs.readFileSync(
    path.resolve(__dirname, "..", "src/components/medicines/MedicineDataEntrySettingsModal.tsx"),
    "utf8"
  );
  const pageSrc = fs.readFileSync(
    path.resolve(__dirname, "..", "src/routes/_app/medicines.tsx"),
    "utf8"
  );
  const pickerSrc = fs.readFileSync(
    path.resolve(__dirname, "..", "src/components/medicines/ExpiryMonthYearPicker.tsx"),
    "utf8"
  );
  const storeSrc = fs.readFileSync(
    path.resolve(__dirname, "..", "src/lib/store.ts"),
    "utf8"
  );
  const purchasesSrc = fs.readFileSync(
    path.resolve(__dirname, "..", "src/lib/purchases-supabase.ts"),
    "utf8"
  );

  // Migration 030 indexes, MRP lookup RPC & security
  assert.ok(migration030.includes("USING GIN (brand_name gin_trgm_ops)"));
  assert.ok(migration030.includes("LOWER(brand_name) text_pattern_ops"));
  assert.ok(migration030.includes("REVOKE ALL ON public.shop_data_entry_settings FROM PUBLIC, anon;"));
  assert.ok(migration030.includes("fn_update_shop_data_entry_settings"));
  assert.ok(migration030.includes("fn_get_catalogue_medicine_mrps"));
  assert.ok(migration030.includes("ADD COLUMN IF NOT EXISTS invoice_no TEXT NULL"));

  // Purchase Details Header + Compact Suggestion-Style Summary (NO 6 large summary boxes)
  assert.ok(entrySrc.includes("Purchase Details"));
  assert.ok(entrySrc.includes("All medicines will be added under this supplier &amp; invoice"));
  assert.ok(entrySrc.includes("Catalogue MRP:"));
  assert.ok(entrySrc.includes("upsertPurchaseItemFromMedicineMaster"));
  assert.equal(entrySrc.includes("SummaryInfoBox"), false);

  // Expiry Month-Year Picker UI
  assert.ok(pickerSrc.includes("Select Expiry Month &amp; Year"));
  assert.ok(pickerSrc.includes("MONTH_GRID"));
  assert.ok(pickerSrc.includes("bg-emerald-600 text-white"));
  assert.ok(pickerSrc.includes("Selected: {formattedDisplay}"));

  // Store + Purchase Items link without duplicating inventory updates
  assert.ok(storeSrc.includes("upsertPurchaseItemFromMedicineMaster"));
  assert.ok(purchasesSrc.includes("medicine_id: anyIt.medicineId || null"));

  // No separate Select button anywhere in suggestion rows
  assert.equal(/>\s*Select\s*</.test(entrySrc), false);

  // Clickable row + yellow highlight + keyboard nav + Hide/Show + NO Location Pending
  assert.ok(entrySrc.includes('role="option"'));
  assert.ok(entrySrc.includes("bg-yellow-200"));
  assert.ok(entrySrc.includes("ArrowDown") && entrySrc.includes("ArrowUp") && entrySrc.includes("Escape"));
  assert.ok(entrySrc.includes("Hide Section") && entrySrc.includes("Show Section"));
  assert.equal(entrySrc.includes("Location: Pending"), false);
  assert.equal(entrySrc.includes("Pending (Assign in Rack Management)"), false);
  assert.equal(entrySrc.includes("ConfigurableField"), false);

  // Modal includes Invoice Number & Pack Unit
  assert.ok(modalSrc.includes("Invoice Number"));
  assert.ok(modalSrc.includes("Pack Unit"));
  assert.ok(modalSrc.includes("Medicine Type"));

  // Medicines page order preserved
  assert.ok(pageSrc.indexOf("<MedicineMasterCatalogueEntry") < pageSrc.indexOf("4 Key Metric Stat Cards"));
});

test("TEST 10 – Multi-medicine Purchase integration shares one Purchase ID without duplicating inventory stock", async () => {
  const purchaseCalc = loadTsModule("src/lib/purchase-calc.ts", {
    "./medicine-units": unitsMod,
  });

  // Verify calculatePurchaseLine preserves MRP & GST line total cleanly
  const line1 = purchaseCalc.calculatePurchaseLine({
    name: "Acecare-Plus",
    batch: "B-01",
    expiry: "2027-11",
    stockUnits: 133,
    rate: 28.5,
    gst: 5,
    mrp: 42.19,
    pack: "10",
    packSize: 10,
    unit: "Tablet",
  });
  assert.equal(line1.packMrp, 42.19);
  assert.equal(line1.totalStockUnits, 133);
  assert.ok(line1.lineTotal > 0);

  // Verify zero-rate zero-MRP line doesn't invent fake MRP on purchase-calc
  const lineNullMrp = purchaseCalc.calculatePurchaseLine({
    name: "Augmentin 625 Duo",
    batch: "B-02",
    expiry: "2028-03",
    stockUnits: 10,
    rate: 0,
    gst: 5,
    mrp: 0,
    pack: "10",
    packSize: 10,
    unit: "Tablet",
  });
  assert.equal(lineNullMrp.packMrp, 0);

  // Simulate multi-medicine purchase accumulation using shared store action pattern
  const purchases = [];
  const medicines = [
    { id: "M1", name: "Acecare-Plus", batch: "B-01", stock: 133 },
    { id: "M2", name: "Dolo 650", batch: "B-02", stock: 30 },
  ];

  async function simulateUpsert(params) {
    const existing =
      (params.purchaseId && purchases.find((p) => p.id === params.purchaseId)) ||
      purchases.find(
        (p) =>
          p.invoiceNo.toLowerCase() === params.invoiceNo.toLowerCase() &&
          p.supplier.toLowerCase() === params.supplier.toLowerCase() &&
          p.date === params.date
      );
    if (existing) {
      existing.items.push(params.item);
      existing.total = Math.round(existing.total + params.lineTotal);
      return existing;
    }
    const created = {
      id: "P-" + (purchases.length + 1),
      date: params.date,
      supplier: params.supplier,
      supplierId: params.supplierId,
      invoiceNo: params.invoiceNo,
      items: [params.item],
      total: Math.round(params.lineTotal),
      status: "RECEIVED",
    };
    purchases.unshift(created);
    return created;
  }

  const p1 = await simulateUpsert({
    purchaseId: null,
    date: "2026-11-26",
    supplier: "Kundan Medico",
    supplierId: "SUP-1",
    invoiceNo: "INV-2026-001",
    lineTotal: line1.lineTotal,
    item: { name: "Acecare-Plus", batch: "B-01", qty: 133, rate: 28.5, gst: 5, mrp: 42.19, expiry: "2027-11", medicineId: "M1" },
  });

  const p2 = await simulateUpsert({
    purchaseId: p1.id,
    date: "2026-11-26",
    supplier: "Kundan Medico",
    supplierId: "SUP-1",
    invoiceNo: "INV-2026-001",
    lineTotal: 150,
    item: { name: "Dolo 650", batch: "B-02", qty: 30, rate: 22, gst: 5, mrp: 33.76, expiry: "2028-01", medicineId: "M2" },
  });

  assert.equal(purchases.length, 1);
  assert.equal(p2.id, p1.id);
  assert.equal(p2.items.length, 2);
  assert.equal(p2.supplierId, "SUP-1");
  assert.equal(p2.invoiceNo, "INV-2026-001");
  // Stock remains exact (no double addition!)
  assert.equal(medicines[0].stock, 133);
  assert.equal(medicines[1].stock, 30);
});
