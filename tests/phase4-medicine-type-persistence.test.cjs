/**
 * RSP MediBill – Product Type (`public.medicines.type`) Persistence & Separation Tests
 * Verifies:
 *  - Only `medicines.type` is read/written for product classification (zero obsolete `medicine_type` calls)
 *  - `units` (product size e.g. 100ml, 30ml, 22g, 75 g) & `pack` & `category` remain independent
 *  - Legacy rows (`type: null`) NEVER display `units` or guess from product name
 *  - 535-row Excel import batch updates persist `type` reliably via chunked `sb_bulkUpdateMedicines`
 *  - Empty extracted `type` never overwrites an existing saved `type`
 *  - Rack Management rule matching accurately uses `medicines.type`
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

function createInMemoryMedicinesDb(seedRows = []) {
  const dbRows = seedRows.map((r) => ({ ...r }));
  let activeTenant = "T_ANAM";

  const mockSupabase = {
    from: (table) => {
      assert.equal(table, "medicines");
      return {
        select: () => {
          const filters = [];
          const chain = {
            eq: (col, val) => {
              filters.push({ col, val });
              return chain;
            },
            ilike: () => chain,
            order: () => chain,
            range: async (from, to) => {
              const data = dbRows
                .filter((r) => r.tenant_id === activeTenant && filters.every((f) => r[f.col] === f.val))
                .slice(from, to + 1);
              return { data, error: null };
            },
          };
          return chain;
        },
        insert: async (payload) => {
          const arr = Array.isArray(payload) ? payload : [payload];
          for (const row of arr) {
            if (row.tenant_id !== activeTenant) {
              return { error: { message: "RLS denied cross-tenant insert" } };
            }
            assert.equal("medicine_type" in row, false, "Insert payload must NEVER include obsolete medicine_type");
            dbRows.push({ ...row });
          }
          return { error: null };
        },
        update: (patch) => {
          assert.equal("medicine_type" in patch, false, "Update payload must NEVER include obsolete medicine_type");
          const filters = [];
          const chain = {
            eq: (col, val) => {
              filters.push({ col, val });
              if (filters.length >= 2) {
                const idx = dbRows.findIndex(
                  (r) => r.tenant_id === activeTenant && filters.every((f) => r[f.col] === f.val)
                );
                if (idx >= 0) {
                  dbRows[idx] = { ...dbRows[idx], ...patch };
                }
                return Promise.resolve({ error: null });
              }
              return chain;
            },
          };
          return chain;
        },
      };
    },
    rpc: async () => ({ data: [], error: null }),
  };

  return {
    dbRows,
    setActiveTenant: (tid) => {
      activeTenant = tid;
    },
    baseMocks: {
      "@/lib/supabase": { supabase: mockSupabase },
      "@/lib/shop-auth-supabase": { ensureShopSupabaseSession: async () => ({ ok: true }) },
      "@/lib/tenant": {
        getActiveTenant: () => ({ id: activeTenant, name: "Anam Medicals" }),
        getActiveStoreKey: (k) => `${activeTenant}_${k}`,
        useTenant: () => ({ id: activeTenant, name: "Anam Medicals" }),
      },
    },
  };
}

test("MED-TYPE 1 – SELECT, INSERT, UPDATE & Excel parse retain distinct medicines.type, units, pack & category (Branded/Generic/Local)", async () => {
  const examples = [
    { id: "M-1", code: "ADS0003", name: "A & D SYRUP", mfr: "J.B.CHEMICAL", type: "Syrup", units: "100ml", pack: "1", category: "Branded", batch: "XSZE25003", expiry: "2026-11", mrp: 110, cost: 80, gst: 12, qty: 5 },
    { id: "M-2", code: "ATO0025", name: "A TO Z", mfr: "ALKEM", type: "Drops", units: "30ml", pack: "1", category: "Branded", batch: "25490918", expiry: "2026-10", mrp: 155, cost: 112, gst: 12, qty: 4 },
    { id: "M-3", code: "ABZ0003", name: "Abzorb", mfr: "SUN PHARMA", type: "Powder", units: "1", pack: "1", category: "Generic", batch: "SXG2424A", expiry: "2028-10", mrp: 165, cost: 120, gst: 12, qty: 8 },
    { id: "M-4", code: "ACN0005", name: "ACNE STAR", mfr: "MANKIND", type: "Gel", units: "22g", pack: "1", category: "Branded", batch: "K2AIY100", expiry: "2027-11", mrp: 120, cost: 85, gst: 12, qty: 6 },
    { id: "M-5", code: "ACN0006", name: "Acne Star Soap", mfr: "MANKIND", type: "General Products", units: "75 g", pack: "1", category: "Local", batch: "A5IBY058", expiry: "2028-06", mrp: 98, cost: 70, gst: 18, qty: 10 },
  ];

  // Legacy DB rows have NULL in `type` and actual sizes in `units`
  const legacySeed = examples.map((ex) => ({
    id: ex.id,
    tenant_id: "T_ANAM",
    code: ex.code,
    name: ex.name,
    company: ex.mfr,
    pack: ex.pack,
    batch: ex.batch,
    expiry: ex.expiry,
    mrp: ex.mrp,
    cost: ex.cost,
    new_rate: ex.cost,
    gst: ex.gst,
    stock: ex.qty,
    units: ex.units,
    type: null,
    category: ex.category,
    rack: null,
    box_no: null,
    min_stock: 10,
    schedule_h: false,
    created_at: "2026-12-01T10:00:00Z",
    updated_at: "2026-12-01T10:00:00Z",
  }));

  const { dbRows, baseMocks } = createInMemoryMedicinesDb(legacySeed);
  const medSupa = loadTsModule("src/lib/medicines-supabase.ts", baseMocks);
  const excelMod = loadTsModule("src/lib/inventory-excel.ts", baseMocks);

  // 1) SELECT on legacy NULL `type` rows must return undefined (never `units` and never auto-guess from product name)
  const beforeFetch = await medSupa.sb_fetchMedicines("T_ANAM");
  assert.equal(beforeFetch.error, null);
  assert.equal(beforeFetch.medicines[0].type, undefined);
  assert.equal(beforeFetch.medicines[0].units, "100ml");
  assert.equal(beforeFetch.medicines[4].category, "Local");

  // 2) INSERT new medicine with explicit `type` & `units` & NULL-type medicine (zero guessing)
  const insertTyped = await medSupa.sb_insertMedicine("T_ANAM", {
    id: "M-NEW-1",
    name: "CETAPHIL CLEANSER",
    batch: "CT-1",
    mrp: 350,
    cost: 280,
    gst: 18,
    stock: 12,
    expiry: "2028-05",
    pack: "1",
    units: "125ml",
    type: "Face Wash",
    category: "Branded",
  });
  assert.equal(insertTyped.error, null);
  assert.equal(dbRows.find((r) => r.id === "M-NEW-1").type, "Face Wash");
  assert.equal(dbRows.find((r) => r.id === "M-NEW-1").units, "125ml");
  assert.equal(dbRows.find((r) => r.id === "M-NEW-1").pack, 1);

  const insertNullType = await medSupa.sb_insertMedicine("T_ANAM", {
    id: "M-NEW-NULL",
    name: "MYSTERY SYRUP",
    batch: "MS-1",
    mrp: 100,
    cost: 70,
    gst: 12,
    stock: 4,
    expiry: "2028-05",
    pack: "1",
    units: "100ml",
  });
  assert.equal(insertNullType.error, null);
  assert.equal(dbRows.find((r) => r.id === "M-NEW-NULL").type, null);

  // 3) Parse pasted Excel containing Type + Product Size (`Unit`), including blank Type row (must remain "")
  const tsv = [
    "Medicine Name\tMFR\tType\tPack\tBatch\tExpiry\tMRP\tP. Rate\tGST\tQty\tUnit",
    ...examples.map((e) => `${e.name}\t${e.mfr}\t${e.type}\t${e.pack}\t${e.batch}\t${e.expiry}\t${e.mrp}\t${e.cost}\t${e.gst}\t${e.qty}\t${e.units}`),
    "NO TYPE SYRUP\tXYZ\t\t1\tNT1\t2028-01\t90\t60\t12\t3\t100ml",
  ].join("\n");
  const parsed = excelMod.parseMedicinePastedText(tsv);
  assert.equal(parsed.length, 6);
  assert.deepEqual(
    parsed.slice(0, 5).map((p) => ({ name: p.name, type: p.type, unit: p.unit })),
    examples.map((e) => ({ name: e.name, type: e.type, unit: e.units }))
  );
  assert.equal(parsed[5].type, "");

  // 4) UPDATE existing 5 showcase batches with `type`
  const bulkUpdates = parsed.slice(0, 5).map((r, idx) => ({
    id: examples[idx].id,
    patch: { type: r.type, units: r.unit, mrp: r.mrp },
  }));
  const updRes = await medSupa.sb_bulkUpdateMedicines("T_ANAM", bulkUpdates);
  assert.equal(updRes.error, null);
  assert.equal(updRes.updatedCount, 5);

  // 5) SELECT back from Supabase and verify `medicines.type`, `units`, `code`, `rack`
  const afterFetch = await medSupa.sb_fetchMedicines("T_ANAM");
  assert.equal(afterFetch.error, null);
  for (const ex of examples) {
    const dbRow = dbRows.find((r) => r.id === ex.id);
    assert.equal(dbRow.type, ex.type, `DB type mismatch for ${ex.name}`);
    assert.equal(dbRow.units, ex.units, `DB units mismatch for ${ex.name}`);

    const fetched = afterFetch.medicines.find((m) => m.id === ex.id);
    assert.equal(fetched.type, ex.type);
    assert.equal(fetched.units, ex.units);
    assert.equal(fetched.category, ex.category);
    assert.equal(fetched.code, ex.code);
    assert.equal(fetched.rack || null, null);
  }
});

test("MED-TYPE 2 – 535-row batch sb_bulkUpdateMedicines persists medicines.type and isolates tenants", async () => {
  const seed535 = Array.from({ length: 535 }, (_, idx) => ({
    id: `M-${idx + 1}`,
    tenant_id: "T_ANAM",
    code: `MED${String(idx + 1).padStart(4, "0")}`,
    name: `MEDICINE ${idx + 1}`,
    batch: `B-${idx + 1}`,
    expiry: "2027-12",
    mrp: 100,
    cost: 70,
    gst: 12,
    stock: 10,
    units: idx % 2 === 0 ? "100ml" : "75 g",
    type: idx === 0 ? "General Products" : null,
  }));
  seed535.push({
    id: "OTHER-SHOP-1",
    tenant_id: "T_OTHER",
    code: "MED0001",
    name: "OTHER SHOP MED",
    batch: "B-OTHER",
    expiry: "2027-12",
    mrp: 50,
    cost: 30,
    gst: 5,
    stock: 5,
    units: "100ml",
    type: "Tablet",
  });

  const { dbRows, baseMocks } = createInMemoryMedicinesDb(seed535);
  const medSupa = loadTsModule("src/lib/medicines-supabase.ts", baseMocks);

  const updates = seed535.slice(0, 535).map((r, i) => ({
    id: r.id,
    patch: {
      type: i === 0 ? "General Products" : i % 3 === 0 ? "Syrup" : i % 3 === 1 ? "Gel" : "Powder",
    },
  }));
  const res = await medSupa.sb_bulkUpdateMedicines("T_ANAM", updates);
  assert.equal(res.error, null);
  assert.equal(res.updatedCount, 535);

  const row0 = dbRows.find((r) => r.id === "M-1");
  const row534 = dbRows.find((r) => r.id === "M-535");
  const otherShopRow = dbRows.find((r) => r.id === "OTHER-SHOP-1");
  assert.equal(row0.type, "General Products");
  assert.equal(row0.units, "100ml");
  assert.equal(row534.type, "Syrup");
  assert.equal(otherShopRow.type, "Tablet");
});

test("MED-TYPE 3 – Rack Management rule matcher uses saved medicines.type accurately", () => {
  const { baseMocks } = createInMemoryMedicinesDb();
  const storageSvc = loadTsModule("src/lib/storage-service.ts", baseMocks);

  const generalRule = {
    id: "RULE-GEN",
    tenant_id: "T_ANAM",
    name: "General Products & Topicals",
    priority: 1,
    status: "active",
    storage_mode: "rack_only",
    medicine_types: ["General Products", "Gel", "Powder"],
    companies: ["ALL"],
    manufacturers: ["ALL"],
    categories: ["ALL"],
    classification: "all",
  };
  const syrupRule = {
    ...generalRule,
    id: "RULE-SYR",
    name: "Syrups & Drops",
    medicine_types: ["Syrup", "Drops"],
  };

  assert.equal(storageSvc.matchesStorageRule({ name: "Acne Star Soap", type: "General Products", units: "75 g" }, generalRule), true);
  assert.equal(storageSvc.matchesStorageRule({ name: "ACNE STAR", type: "Gel", units: "22g" }, generalRule), true);
  assert.equal(storageSvc.matchesStorageRule({ name: "Abzorb", type: "Powder", units: "1" }, generalRule), true);
  assert.equal(storageSvc.matchesStorageRule({ name: "A & D SYRUP", type: "Syrup", units: "100ml" }, syrupRule), true);
  assert.equal(storageSvc.matchesStorageRule({ name: "A TO Z", type: "Drops", units: "30ml" }, syrupRule), true);
  assert.equal(storageSvc.matchesStorageRule({ name: "Acne Star Soap", type: "General Products", units: "75 g" }, syrupRule), false);
});

test("MED-TYPE 4 – Obsolete medicines.medicine_type removed from app code & UI/migration checks pass", () => {
  const medSupaSrc = fs.readFileSync(path.resolve(__dirname, "..", "src/lib/medicines-supabase.ts"), "utf8");
  assert.equal(/\bmedicine_type\b/.test(medSupaSrc), false, "src/lib/medicines-supabase.ts must have zero medicine_type references");

  const sql = fs.readFileSync(
    path.resolve(__dirname, "..", "supabase/migrations/portal/034_medicines_medicine_type.sql"),
    "utf8"
  );
  assert.ok(sql.includes("ADD COLUMN IF NOT EXISTS type TEXT"));
  assert.ok(sql.includes("idx_medicines_tenant_type"));
  assert.ok(sql.includes("NOTIFY pgrst, 'reload schema';"));

  const medicinesSrc = fs.readFileSync(path.resolve(__dirname, "..", "src/routes/_app/medicines.tsx"), "utf8");
  assert.equal(medicinesSrc.includes("Product Size"), false, "Medicines page must NOT contain Product Size");
  assert.equal(medicinesSrc.includes("info.unitLabel"), false, "Medicines table must NEVER reference info.unitLabel");
  assert.equal(medicinesSrc.includes('{m.units || info.unitLabel || "—"}'), false, "Unit column must NEVER fall back to info.unitLabel / type");
  assert.ok(medicinesSrc.includes('{m.units?.trim() || "—"}'));
  assert.ok(medicinesSrc.includes(">Type<"));
  assert.ok(medicinesSrc.includes(">Unit<"));
  assert.ok(medicinesSrc.includes(">Category<"));
  assert.ok(medicinesSrc.includes(">Pack<"));
  assert.ok(medicinesSrc.includes('<SelectItem value="Local">Local</SelectItem>'));
  assert.equal(/m\.type\s*\|\|\s*"Tablet"/.test(medicinesSrc), false);

  const importModalSrc = fs.readFileSync(path.resolve(__dirname, "..", "src/components/app/MedicineImportModal.tsx"), "utf8");
  assert.equal(importModalSrc.includes("Product Size"), false, "Excel import modal must NOT contain Product Size");
  assert.equal(importModalSrc.includes('row.unit || row.type || "Tablet"'), false);

  const auditSrc = fs.readFileSync(path.resolve(__dirname, "..", "src/routes/_app/audit-inventory.tsx"), "utf8");
  assert.equal(auditSrc.includes('"Unit": pInfo.unitLabel'), false, "Audit export Unit must not fall back to pInfo.unitLabel");
  assert.ok(auditSrc.includes('"Unit": m.units?.trim() || "—"'));

  const printSrc = fs.readFileSync(path.resolve(__dirname, "..", "src/lib/print.ts"), "utf8");
  assert.equal(printSrc.includes("med?.units || med?.type"), false, "Print must NEVER fall back med?.units to med?.type");

  const excelSrc = fs.readFileSync(path.resolve(__dirname, "..", "src/lib/inventory-excel.ts"), "utf8");
  assert.ok(excelSrc.includes('"Type": m.type?.trim() || "—"'));
  assert.ok(excelSrc.includes('"Unit": m.units?.trim() || "—"'));
  assert.ok(excelSrc.includes('"Category": m.category || "—"'));
  assert.ok(excelSrc.includes('"Pack": m.pack !== undefined'));
  assert.ok(excelSrc.includes('"Types": "Tablet"'));
  assert.ok(excelSrc.includes('"Unit": "500mg"'));
  assert.ok(excelSrc.includes('"Pack Size": 10'));
});

test("MED-TYPE 5 – Numeric Pack validation, unit/stock/billing math & Migration 035 integer SQL safety", () => {
  const unitsMod = loadTsModule("src/lib/medicine-units.ts");
  const excelMod = loadTsModule("src/lib/inventory-excel.ts");
  const purchaseCalc = loadTsModule("src/lib/purchase-calc.ts");

  assert.equal(unitsMod.isValidNumericPackInput(1), true);
  assert.equal(unitsMod.isValidNumericPackInput("10"), true);
  assert.equal(unitsMod.isValidNumericPackInput("100"), true);
  assert.equal(unitsMod.isValidNumericPackInput(""), true);
  assert.equal(unitsMod.isValidNumericPackInput("10 tablets"), false);
  assert.equal(unitsMod.isValidNumericPackInput("10's"), false);
  assert.equal(unitsMod.isValidNumericPackInput("0"), false);

  // Valid numeric Pack + Unit + Type + Category import
  const validTsv = [
    "Medicine Name\tMFR\tType\tUnit\tCategory\tPack\tBatch\tExpiry\tMRP\tP. Rate\tGST\tQty",
    "DOLO 650\tMICRO\tTablet\t650mg\tBranded\t15\tB1\t2028-03\t34\t24\t12\t5",
    "NIVEA CREAM\tNIVEA\tCosmetics\t100ml\tLocal\t1\tN1\t2028-06\t199\t140\t18\t4",
    "BAD PACK TEXT\tACME\tTablet\t500mg\tGeneric\t10 tablets\tBP1\t2028-01\t50\t35\t5\t2",
  ].join("\n");
  const rows = excelMod.parseMedicinePastedText(validTsv);
  assert.equal(rows.length, 3);

  assert.equal(rows[0].type, "Tablet");
  assert.equal(rows[0].unit, "650mg");
  assert.equal(rows[0].category, "Branded");
  assert.equal(rows[0].pack, "15");
  assert.equal(rows[0].stock, 75);
  assert.equal(rows[0].check, "OK");

  assert.equal(rows[1].type, "Cosmetics");
  assert.equal(rows[1].unit, "100ml");
  assert.equal(rows[1].category, "Local");
  assert.equal(rows[1].pack, "1");
  assert.equal(rows[1].stock, 4);

  assert.equal(rows[2].check, "ERROR");
  assert.ok(rows[2].validationErrors.some((e) => e.includes("Pack must be numeric only")));

  // Purchase, Valuation & Billing unit MRP calculations with numeric Pack
  const line = purchaseCalc.calculatePurchaseLine({
    name: "DOLO 650",
    batch: "B1",
    qty: 5,
    qtyMode: "packs",
    pack: 15,
    unit: "650mg",
    rate: 24,
    mrp: 34,
    gst: 12,
  });
  assert.equal(line.packSize, 15);
  assert.equal(line.totalStockUnits, 75);
  assert.equal(line.unitLabel, "650mg");

  const sql035 = fs.readFileSync(
    path.resolve(__dirname, "..", "supabase/migrations/portal/035_medicines_pack_integer.sql"),
    "utf8"
  );
  assert.ok(sql035.includes("ALTER COLUMN pack TYPE INTEGER"));
  assert.ok(sql035.includes("chk_medicines_pack_positive"));
  assert.ok(sql035.includes("fn_lookup_medicine_by_barcode"));
  assert.ok(sql035.includes("pack            INTEGER"));
});

test("MED-TYPE 6 – Tablet + 500mg + 10 pack mapping, NULL unit -> '—', Excel Types/Unit/Pack Size & non-destructive update preservation", async () => {
  const unitsMod = loadTsModule("src/lib/medicine-units.ts");
  const excelMod = loadTsModule("src/lib/inventory-excel.ts");

  // 1) Unit display helper & parsePackInfo never fall back to dosage form (Tablet/Syrup/Capsule)
  assert.equal(unitsMod.formatMedicineUnitDisplay(null), "—");
  assert.equal(unitsMod.formatMedicineUnitDisplay(undefined), "—");
  assert.equal(unitsMod.formatMedicineUnitDisplay("   "), "—");
  assert.equal(unitsMod.formatMedicineUnitDisplay("500mg"), "500mg");

  const nullUnitPackInfo = unitsMod.parsePackInfo({ pack: 10, units: null, type: "Tablet" });
  assert.equal(nullUnitPackInfo.packSize, 10);
  assert.equal(nullUnitPackInfo.unitLabel, "Unit");
  assert.notEqual(nullUnitPackInfo.unitLabel, "Tablet");

  const syrupPackInfo = unitsMod.parsePackInfo({ pack: 1, units: undefined, type: "Syrup" });
  assert.equal(syrupPackInfo.unitLabel, "Unit");
  assert.notEqual(syrupPackInfo.unitLabel, "Syrup");
  assert.notEqual(syrupPackInfo.unitLabel, "Bottle");

  const capPackInfo = unitsMod.parsePackInfo({ pack: 10, units: undefined, type: "Capsule" });
  assert.equal(capPackInfo.unitLabel, "Unit");
  assert.notEqual(capPackInfo.unitLabel, "Capsule");

  // 2) Excel import template mapping: Types -> type, Unit -> units, Pack Size -> pack
  const tsv = [
    "Medicine Name\tMFR\tTypes\tUnit\tCategory\tPack Size\tBatch\tExpiry\tMRP\tP. Rate\tGST\tQty (Packs)\tExtra Qty\tStock (Base Units)",
    "PARACETAMOL 500\tCIPLA\tTablet\t500mg\tBranded\t10\tPARA-10\t2028-06\t25\t18\t5\t4\t0\t40",
    "NULL UNIT SYRUP\tALKEM\tSyrup\t\tGeneric\t1\tNU-1\t2028-01\t110\t80\t12\t3\t0\t3",
    "NO UNIT STOCK TEST\tMICRO\tTablet\t—\tBranded\t10\tNS-1\t2028-02\t30\t20\t5\t2\t0\t20",
  ].join("\n");
  const parsed = excelMod.parseMedicinePastedText(tsv);
  assert.equal(parsed.length, 3);
  assert.deepEqual(
    { type: parsed[0].type, unit: parsed[0].unit, pack: parsed[0].pack, stock: parsed[0].stock },
    { type: "Tablet", unit: "500mg", pack: "10", stock: 40 }
  );
  // Missing / placeholder Unit stays empty "" (must NOT pick up Stock (Base Units) or Tablet/Syrup!)
  assert.equal(parsed[1].type, "Syrup");
  assert.equal(parsed[1].unit, "");
  assert.equal(parsed[1].pack, "1");
  assert.equal(parsed[2].type, "Tablet");
  assert.equal(parsed[2].unit, "");
  assert.equal(parsed[2].pack, "10");

  // 3) Supabase CRUD + non-destructive update preservation (blank updates never overwrite valid values)
  const { dbRows, baseMocks } = createInMemoryMedicinesDb([]);
  const medSupa = loadTsModule("src/lib/medicines-supabase.ts", baseMocks);

  const ins = await medSupa.sb_insertMedicine("T_ANAM", {
    id: "M-500MG",
    name: "PARACETAMOL 500",
    company: "CIPLA",
    type: "Tablet",
    units: "500mg",
    pack: 10,
    category: "Branded",
    batch: "PARA-10",
    expiry: "2028-06",
    mrp: 25,
    cost: 18,
    gst: 5,
    stock: 40,
  });
  assert.equal(ins.error, null);

  const dbRec = dbRows.find((r) => r.id === "M-500MG");
  assert.equal(dbRec.type, "Tablet");
  assert.equal(dbRec.units, "500mg");
  assert.equal(dbRec.pack, 10);

  // Attempt partial update containing blank type/units and undefined pack -> existing DB values MUST remain intact
  const blankUpdate = await medSupa.sb_updateMedicine("T_ANAM", "M-500MG", {
    mrp: 28,
    type: "",
    units: "   ",
    pack: undefined,
  });
  assert.equal(blankUpdate.error, null);
  const updatedDbRec = dbRows.find((r) => r.id === "M-500MG");
  assert.equal(updatedDbRec.mrp, 28);
  assert.equal(updatedDbRec.type, "Tablet");
  assert.equal(updatedDbRec.units, "500mg");
  assert.equal(updatedDbRec.pack, 10);

  // Fetch back & verify UI display columns
  const fetched = await medSupa.sb_fetchMedicines("T_ANAM");
  assert.equal(fetched.error, null);
  const med = fetched.medicines.find((m) => m.id === "M-500MG");
  assert.equal(med.type, "Tablet");
  assert.equal(med.units, "500mg");
  assert.equal(med.pack, 10);
  assert.equal(unitsMod.formatMedicineUnitDisplay(med.units), "500mg");
});
