import * as XLSX from "xlsx";
import type { Medicine } from "@/data/medicines";
import {
  parsePackInfo,
  parseNumericPack,
  isValidNumericPackInput,
  calculateStock,
  calculateUnitMrp,
  calculateUnitPurchaseRate,
  calculateMedicineValuation,
} from "./medicine-units";

export interface ParsedImportRow {
  id?: string;
  rack?: string;
  box_no?: string;
  name: string;
  supplier?: string;
  invoiceNo?: string;
  supplierDate?: string;
  company: string; // MFR
  type: string;
  category?: string;
  drugName: string; // Drug Name / Composition
  hsn: string;
  pack: string;
  batch: string;
  expiry: string;
  mrp: number; // Pack MRP
  cost: number; // P. Rate
  gst: number;
  qtyPacks: number; // Qty in Packs
  extraQty: number; // Loose Extra Qty
  stock: number; // Calculated Authoritative Stock (Base Units)
  importedStock?: number; // Stock as written in Excel (if provided)
  stockDiscrepancy?: boolean;
  unit: string;
  packSize: number;
  unitMrp?: number;
  unitCost?: number;
  validationErrors?: string[];
  check?: "OK" | "WARNING" | "ERROR" | "AI" | string;
  source?: string;
}

export const SAMPLE_EXCEL_PASTE_TEXT = `Medicine Name\tSupplier\tInvoice No\tSupplier Date\tMFR\tDrug Name / Composition\tTypes\tUnit\tCategory\tHSN\tPack Size\tBatch\tExpiry\tMRP\tP. Rate\tGST\tQty\tExtra Qty\nCETABLOCK TRIO\tAMBIKAA MEDINEEDS\t2600073008278\t29/09/2026\tATO\tACECLOFENAC + PARACETAMOL\tTablet\t500mg\tBranded\t30049099\t10\t25S3GTB062\t2027-08\t201.56\t170.00\t5\t10\t0`;

/** Format date string or excel serial to YYYY-MM */
export function normalizeExpiryDate(val: any): string {
  if (!val) return "";
  if (typeof val === "number") {
    // Excel date serial number
    const date = new Date(Math.round((val - 25569) * 86400 * 1000));
    if (!isNaN(date.getTime())) {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      return `${year}-${month}`;
    }
  }

  const str = String(val).trim().toUpperCase();
  if (!str) return "";

  // Already YYYY-MM
  if (/^\d{4}-\d{2}$/.test(str)) return str;

  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str.slice(0, 7);

  // MM/YYYY or MM-YYYY
  const mYMatch = str.match(/^(\d{1,2})[\/\-](\d{4})$/);
  if (mYMatch) {
    const month = mYMatch[1].padStart(2, "0");
    return `${mYMatch[2]}-${month}`;
  }

  // MM/YY or MM-YY (e.g. 08/27 -> 2027-08)
  const mYYMatch = str.match(/^(\d{1,2})[\/\-](\d{2})$/);
  if (mYYMatch) {
    const month = mYYMatch[1].padStart(2, "0");
    const year = 2000 + Number(mYYMatch[2]);
    return `${year}-${month}`;
  }

  // Month name e.g. AUG-27 or AUG/2027 or AUGUST 2027
  const months: Record<string, string> = {
    JAN: "01", FEB: "02", MAR: "03", APR: "04", MAY: "05", JUN: "06",
    JUL: "07", AUG: "08", SEP: "09", OCT: "10", NOV: "11", DEC: "12",
  };
  const namedMatch = str.match(/([A-Z]{3,9})[\s\/\-\.]*(\d{2,4})/);
  if (namedMatch) {
    const prefix = namedMatch[1].slice(0, 3);
    const m = months[prefix];
    if (m) {
      let yr = Number(namedMatch[2]);
      if (yr < 100) yr += 2000;
      return `${yr}-${m}`;
    }
  }

  return str;
}

/** Clean & extract numeric HSN (4, 6, 8 digits) */
export function normalizeHsnCode(val: any): string {
  if (!val) return "";
  const str = String(val).trim();
  return str.replace(/[^0-9A-Z]/gi, "");
}

/** Export full or filtered inventory stock to Excel (.xlsx) */
export function exportInventoryToExcel(
  medicines: Medicine[],
  storeName: string = "RSP Pharmacy",
  filterLabel?: string
) {
  const dateStr = new Date().toISOString().slice(0, 10);
  const rows = medicines.map((m) => {
    const v = calculateMedicineValuation(m);
    const info = parsePackInfo(m);
    const packQty = info.packSize > 1 ? Math.floor(v.stockUnits / info.packSize) : v.stockUnits;
    const extraQty = info.packSize > 1 ? v.stockUnits % info.packSize : 0;

    return {
      "Medicine Name": m.name,
      "Supplier": m.supplier || "—",
      "MFR": m.company || "—",
      "Drug Name / Composition": m.generic || "—",
      "Type": m.type?.trim() || "—",
      "Unit": m.units?.trim() || "—",
      "Category": m.category || "—",
      "HSN": m.hsn || "—",
      "Pack": m.pack !== undefined && m.pack !== null ? m.pack : "—",
      "Batch": m.batch,
      "Expiry": m.expiry || "—",
      "MRP (Pack)": v.packMrp.toFixed(2),
      "P. Rate (Pack)": v.packPurchaseRate.toFixed(2),
      "GST %": m.gst,
      "Qty (Packs)": packQty,
      "Extra Qty": extraQty,
      "Stock (Base Units)": v.stockUnits,
      "Purchase Valuation (Cost)": v.purchaseValuation,
      "Retail Valuation (MRP)": v.retailValuation,
      "Rack": m.rack || "—",
    };
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  ws["!cols"] = [
    { wch: 28 }, // Name
    { wch: 22 }, // Supplier
    { wch: 18 }, // MFR
    { wch: 28 }, // Composition
    { wch: 16 }, // Type
    { wch: 14 }, // Unit
    { wch: 12 }, // Category
    { wch: 12 }, // HSN
    { wch: 10 }, // Pack
    { wch: 14 }, // Batch
    { wch: 12 }, // Expiry
    { wch: 14 }, // MRP
    { wch: 14 }, // P. Rate
    { wch: 8 },  // GST
    { wch: 12 }, // Qty (Packs)
    { wch: 10 }, // Extra Qty
    { wch: 18 }, // Stock
    { wch: 22 }, // Purchase Valuation
    { wch: 20 }, // Retail Valuation
    { wch: 10 }, // Rack
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Inventory");
  const fileName = `${storeName.replace(/[^a-zA-Z0-9]/g, "_")}_Inventory_${dateStr}.xlsx`;
  XLSX.writeFile(wb, fileName);
}

/** Generate a clean template for bulk import with separate Types, Unit, and Pack Size columns */
export function generateMedicineExcelTemplate() {
  const sampleData = [
    {
      "Medicine Name": "PARACETAMOL 500",
      "Supplier": "AMBIKAA MEDINEEDS",
      "Invoice No": "2600073008278",
      "Supplier Date": "29/09/2026",
      "MFR": "CIPLA",
      "Drug Name / Composition": "PARACETAMOL IP 500MG",
      "Types": "Tablet",
      "Unit": "500mg",
      "Category": "Branded",
      "HSN": "30049099",
      "Pack Size": 10,
      "Batch": "25S3GTB062",
      "Expiry": "2027-08",
      "MRP": 20.00,
      "P. Rate": 14.00,
      "GST %": 5,
      "Qty (Packs)": 10,
      "Extra Qty": 0,
      "Stock (Base Units)": 100,
    },
    {
      "Medicine Name": "DOLO 650",
      "Supplier": "MEDISAFE PHARMA",
      "Invoice No": "INV-10928",
      "Supplier Date": "01/10/2026",
      "MFR": "MICRO",
      "Drug Name / Composition": "PARACETAMOL 650MG",
      "Types": "Tablet",
      "Unit": "650mg",
      "Category": "Branded",
      "HSN": "300490",
      "Pack Size": 15,
      "Batch": "DL9901",
      "Expiry": "2028-03",
      "MRP": 34.00,
      "P. Rate": 24.50,
      "GST %": 12,
      "Qty (Packs)": 5,
      "Extra Qty": 6,
      "Stock (Base Units)": 81,
    },
    {
      "Medicine Name": "ASCORIL LS SYRUP",
      "Supplier": "GLENMARK PHARMA",
      "Invoice No": "INV-7788",
      "Supplier Date": "05/10/2026",
      "MFR": "GLENMARK",
      "Drug Name / Composition": "LEVOSALBUTAMOL + AMBROXOL",
      "Types": "Syrup",
      "Unit": "100ml",
      "Category": "Branded",
      "HSN": "300490",
      "Pack Size": 1,
      "Batch": "ASC554",
      "Expiry": "2027-02",
      "MRP": 118.00,
      "P. Rate": 75.00,
      "GST %": 12,
      "Qty (Packs)": 1,
      "Extra Qty": 0,
      "Stock (Base Units)": 1,
    },
  ];

  const ws = XLSX.utils.json_to_sheet(sampleData);
  ws["!cols"] = [
    { wch: 24 }, // Medicine Name
    { wch: 20 }, // Supplier
    { wch: 16 }, // Invoice No
    { wch: 14 }, // Supplier Date
    { wch: 16 }, // MFR
    { wch: 28 }, // Composition
    { wch: 14 }, // Type
    { wch: 12 }, // Unit
    { wch: 12 }, // Category
    { wch: 12 }, // HSN
    { wch: 10 }, // Pack
    { wch: 14 }, // Batch
    { wch: 12 }, // Expiry
    { wch: 10 }, // MRP
    { wch: 12 }, // P. Rate
    { wch: 8 },  // GST
    { wch: 12 }, // Qty (Packs)
    { wch: 10 }, // Extra Qty
    { wch: 18 }, // Stock
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Standardized Template");
  XLSX.writeFile(wb, "RSP_Medicines_Import_Template.xlsx");
}

/** Helper to validate and calculate a row's standardized fields */
function processImportRow(
  raw: {
    name: string;
    supplier?: string;
    invoiceNo?: string;
    supplierDate?: string;
    company?: string;
    drugName?: string;
    type?: string;
    category?: string;
    hsn?: string;
    pack?: string;
    batch?: string;
    expiry?: string;
    mrp: number;
    cost: number;
    gst: number;
    qtyPacks: number;
    extraQty: number;
    importedStock?: number;
    unit?: string;
    rack?: string;
    box_no?: string;
    source?: string;
  },
  idx: number
): ParsedImportRow {
  const errors: string[] = [];

  if (!raw.name.trim()) {
    errors.push("Medicine Name is missing");
  }
  if (!raw.batch?.trim()) {
    errors.push("Batch is missing");
  }
  if (!raw.expiry?.trim()) {
    errors.push("Expiry is missing or invalid");
  }
  if (raw.mrp <= 0) {
    errors.push("MRP must be greater than ₹0");
  }
  if (raw.cost < 0) {
    errors.push("P. Rate cannot be negative");
  }
  if (raw.qtyPacks < 0) {
    errors.push("Qty (Packs) cannot be negative");
  }
  if (raw.extraQty < 0) {
    errors.push("Extra Qty cannot be negative");
  }

  const sanitizePlaceholder = (v?: string) => {
    const clean = (v ?? "").trim();
    return clean === "—" || clean === "-" || clean.toUpperCase() === "N/A" ? "" : clean;
  };
  const cleanRawType = sanitizePlaceholder(raw.type);
  const cleanRawUnit = sanitizePlaceholder(raw.unit);
  const cleanRawPack = sanitizePlaceholder(raw.pack);

  if (!isValidNumericPackInput(cleanRawPack)) {
    errors.push("Pack must be numeric only (e.g. 1, 10, 20, 100)");
  }

  // Parse pack configuration strictly for numeric Pack values (or default 1 for stock calculation when empty)
  const numericPack = parseNumericPack(cleanRawPack);
  const pInfo = parsePackInfo({
    pack: numericPack,
    unit: cleanRawUnit,
    type: cleanRawType,
  });

  const calculatedStock = calculateStock(raw.qtyPacks, raw.extraQty, pInfo.packSize);

  let stockDiscrepancy = false;
  if (
    raw.importedStock !== undefined &&
    raw.importedStock > 0 &&
    raw.importedStock !== calculatedStock
  ) {
    stockDiscrepancy = true;
    errors.push(
      `Conflicting stock: File says ${raw.importedStock}, but calculation (${raw.qtyPacks} packs × ${pInfo.packSize} + ${raw.extraQty} extra) is ${calculatedStock}`
    );
  }

  const unitMrp = calculateUnitMrp(raw.mrp, pInfo.packSize);
  const unitCost = calculateUnitPurchaseRate(raw.cost, pInfo.packSize);

  let checkStatus: "OK" | "WARNING" | "ERROR" = "OK";
  if (errors.length > 0) {
    checkStatus = errors.some((e) =>
      e.includes("missing") || e.includes("must be") || e.includes("cannot be")
    )
      ? "ERROR"
      : "WARNING";
  }

  const rawCatLower = (raw.category || "").trim().toLowerCase();
  const normalizedCategory =
    rawCatLower === "generic" ? "Generic" : rawCatLower === "local" ? "Local" : rawCatLower === "branded" ? "Branded" : "";

  return {
    id: `row-${idx}-${Date.now()}`,
    name: raw.name.trim(),
    supplier: raw.supplier?.trim() || "",
    invoiceNo: raw.invoiceNo?.trim() || "",
    supplierDate: raw.supplierDate?.trim() || "",
    company: raw.company?.trim() || "",
    drugName: raw.drugName?.trim() || "",
    type: cleanRawType,
    category: normalizedCategory,
    hsn: raw.hsn?.trim() || "",
    pack: numericPack !== undefined ? String(numericPack) : cleanRawPack,
    batch: raw.batch?.trim() || "",
    expiry: raw.expiry?.trim() || "",
    mrp: raw.mrp,
    cost: raw.cost,
    gst: raw.gst,
    qtyPacks: raw.qtyPacks,
    extraQty: raw.extraQty,
    rack: raw.rack?.trim() || "",
    box_no: raw.box_no?.trim() || "",
    stock: calculatedStock,
    importedStock: raw.importedStock,
    stockDiscrepancy,
    unit: cleanRawUnit,
    packSize: pInfo.packSize,
    unitMrp,
    unitCost,
    validationErrors: errors,
    check: checkStatus,
    source: raw.source || "Excel",
  };
}

/** Parse uploaded Excel (.xlsx, .xls) or CSV file */
export async function parseMedicineExcelFile(file: File): Promise<ParsedImportRow[]> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: "array", cellDates: false });
  const sheetName = wb.SheetNames[0];
  if (!sheetName) throw new Error("File has no readable worksheets.");

  const sheet = wb.Sheets[sheetName];
  const rawRows = XLSX.utils.sheet_to_json<Record<string, any>>(sheet, {
    header: 0,
    defval: "",
    blankrows: false,
    raw: false,
  });

  if (!rawRows || rawRows.length === 0) {
    throw new Error("No data rows found in the sheet.");
  }

  const firstRow = rawRows[0];
  const keys = Object.keys(firstRow);
  const cleanKey = (k: string) => k.toLowerCase().replace(/[^a-z0-9]/g, "");

  const findKey = (candidates: string[], excludeSubstrings: string[] = []): string | undefined => {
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

  const nameKey = findKey(["itemname", "medicinename", "productname", "itemdescription", "medicine", "product", "name"]);
  const supplierKey = findKey(["supplier", "suppliername", "distributor", "party", "wholesaler", "vendor"]);
  const invoiceKey = findKey(["invoiceno", "invoice", "billno", "invno", "invoicenumber"]);
  const dateKey = findKey(["supplierdate", "invoicedate", "billdate", "date"]);
  const mfrKey = findKey(["manufacturer", "mfr", "company", "mfg", "brand", "make"]);
  const drugKey = findKey(["drugname", "composition", "drugnamecomposition", "generic", "genericname", "salt", "saltcomposition"]);
  const typeKey = findKey(["types", "type", "medicinetype", "dosageform", "form"], ["category", "gst", "tax"]);
  const categoryKey = findKey(["category", "cat", "productcategory"]);
  const hsnKey = findKey(["hsncode", "hsn", "hsnsac", "sac"]);
  const gstKey = findKey(["gst", "gstpercent", "taxpercent", "taxrate", "tax"]);
  const packKey = findKey(["packsize", "pack", "packing", "pkg"], ["purchase", "mrp", "rate", "cost", "gst", "tax", "unit", "qty", "quantity", "extra", "stock"]);
  const batchKey = findKey(["batch", "batchno", "batchnumber", "lot"]);
  const expiryKey = findKey(["expiry", "expirydate", "exp", "expdate"]);
  const mrpKey = findKey(["mrp", "maxretailprice", "retailprice", "packmrp", "sellingprice"], ["purchase", "cost", "prate"]);
  const costKey = findKey(["purchaserate", "purchaseprice", "prate", "costprice", "cost", "rate"], ["mrp", "retail", "sale", "tax", "gst"]);
  const qtyPacksKey = findKey(["qtypacks", "qtyparks", "packsqty", "qty", "quantity", "packs"], ["extra", "loose", "free", "bonus", "packsize", "packing", "pkg", "size"]);
  const extraQtyKey = findKey(["extraqty", "qtyextra", "looseqty", "freeqty", "extraunits", "extra", "loose"], ["packsize"]);
  const stockKey = findKey(["stockbaseunits", "baseunits", "totalunits", "totalstock", "stock"], ["extra", "loose", "packsize"]);
  const unitKey = findKey(["unit", "units", "uom", "sellingunit", "baseunit", "strength", "productsize", "size"], ["pack", "qty", "quantity", "extra", "stock", "total", "min"]);
  const rackKey = findKey(["rackno", "shelfno", "rack", "shelf", "location"], ["box", "bin"]);
  const boxKey = findKey(["boxno", "binno", "box", "bin"], ["rack", "shelf"]);

  const result: ParsedImportRow[] = [];

  for (let i = 0; i < rawRows.length; i++) {
    const row = rawRows[i];
    const name = nameKey ? String(row[nameKey] ?? "").trim() : "";
    if (!name) continue;

    const supplier = supplierKey ? String(row[supplierKey] ?? "").trim() : "";
    const invoiceNo = invoiceKey ? String(row[invoiceKey] ?? "").trim() : "";
    const supplierDate = dateKey ? String(row[dateKey] ?? "").trim() : "";
    const company = mfrKey ? String(row[mfrKey] ?? "").trim() : "";
    const drugName = drugKey ? String(row[drugKey] ?? "").trim() : "";
    const type = typeKey ? String(row[typeKey] ?? "").trim() : "";
    const category = categoryKey ? String(row[categoryKey] ?? "").trim() : "";
    const hsn = hsnKey ? normalizeHsnCode(row[hsnKey]) : "";
    const batch = batchKey ? String(row[batchKey] ?? "").trim() : "";
    const expiry = expiryKey ? normalizeExpiryDate(row[expiryKey]) : "";

    const mrp = mrpKey ? Number(String(row[mrpKey]).replace(/[^0-9.]/g, "")) || 0 : 0;
    const cost = costKey ? Number(String(row[costKey]).replace(/[^0-9.]/g, "")) || 0 : 0;
    const gst = gstKey ? Number(String(row[gstKey]).replace(/[^0-9.]/g, "")) || 5 : 5;
    const pack = packKey ? String(row[packKey] ?? "").trim() : "";

    const rawQty = qtyPacksKey ? Number(String(row[qtyPacksKey]).replace(/[^0-9.]/g, "")) || 0 : 1;
    const rawExtra = extraQtyKey ? Number(String(row[extraQtyKey]).replace(/[^0-9.]/g, "")) || 0 : 0;
    const rawStock = stockKey ? Number(String(row[stockKey]).replace(/[^0-9.]/g, "")) : undefined;
    const unit = unitKey ? String(row[unitKey] ?? "").trim() : "";
    const rack = rackKey ? String(row[rackKey] ?? "").trim() : "";
    const box_no = boxKey ? String(row[boxKey] ?? "").trim() : "";

    const processed = processImportRow(
      {
        name,
        supplier,
        invoiceNo,
        supplierDate,
        company,
        drugName,
        type,
        category,
        hsn,
        pack,
        batch,
        expiry,
        mrp,
        cost,
        gst,
        qtyPacks: rawQty,
        extraQty: rawExtra,
        importedStock: rawStock,
        unit,
        rack,
        box_no,
        source: "Excel",
      },
      i
    );

    result.push(processed);
  }

  return result;
}

/** Parse raw text copied and pasted from Excel */
export function parseMedicinePastedText(rawText: string): ParsedImportRow[] {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length === 0) return [];

  const firstLine = lines[0];
  const isTab = firstLine.includes("\t");

  const rows: string[][] = lines.map((line) => {
    if (isTab) return line.split("\t").map((c) => c.trim());
    if (line.includes(",")) return line.split(",").map((c) => c.trim());
    return line.split(/\s{2,}/).map((c) => c.trim());
  });

  if (rows.length === 0) return [];

  const headerRow = rows[0];
  const cleanHeader = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, "");
  const headers = headerRow.map(cleanHeader);

  const findIdx = (candidates: string[], excludeSubstrings: string[] = []): number => {
    for (const cand of candidates) {
      const exactIdx = headers.findIndex((h) => h === cand);
      if (exactIdx !== -1) return exactIdx;
    }
    return headers.findIndex((h) => {
      if (excludeSubstrings.some((ex) => h.includes(ex))) return false;
      return candidates.some((cand) => h.includes(cand));
    });
  };

  const nameIdx = findIdx(["itemname", "medicinename", "productname", "medicine", "product", "name"]);
  const isHeader = nameIdx !== -1;
  const dataRows = isHeader ? rows.slice(1) : rows;

  const supplierIdx = isHeader ? findIdx(["supplier", "suppliername", "distributor", "party", "vendor", "wholesaler"]) : -1;
  const invIdx = isHeader ? findIdx(["invoiceno", "invoice", "billno", "invno", "invoicenumber"]) : -1;
  const dateIdx = isHeader ? findIdx(["supplierdate", "invoicedate", "billdate", "date"]) : -1;
  const mfrIdx = isHeader ? findIdx(["manufacturer", "mfr", "company", "mfg", "brand", "make"]) : -1;
  const drugIdx = isHeader ? findIdx(["drugname", "composition", "drugnamecomposition", "generic", "genericname", "salt"]) : -1;
  const typeIdx = isHeader ? findIdx(["types", "type", "dosageform", "form", "medicinetype"], ["category", "gst", "tax"]) : -1;
  const categoryIdx = isHeader ? findIdx(["category", "cat", "productcategory"]) : -1;
  const hsnIdx = isHeader ? findIdx(["hsn", "hsncode", "hsnsac", "sac"]) : -1;
  const packIdx = isHeader ? findIdx(["packsize", "pack", "packing", "pkg"], ["purchase", "mrp", "rate", "cost", "gst", "tax", "unit", "qty", "quantity", "extra", "stock"]) : -1;
  const batchIdx = isHeader ? findIdx(["batch", "batchno", "batchnumber", "lot"]) : -1;
  const expIdx = isHeader ? findIdx(["expiry", "expirydate", "exp", "expdate"]) : -1;
  const mrpIdx = isHeader ? findIdx(["mrp", "maxretailprice", "retailprice", "packmrp", "price"], ["purchase", "cost", "prate"]) : -1;
  const costIdx = isHeader ? findIdx(["purchaserate", "purchaseprice", "prate", "costprice", "cost", "rate"], ["mrp", "retail", "sale", "tax", "gst"]) : -1;
  const gstIdx = isHeader ? findIdx(["gst", "gstpercent", "taxpercent", "taxrate", "tax"]) : -1;
  const qtyPacksIdx = isHeader ? findIdx(["qtypacks", "qtyparks", "packsqty", "qty", "quantity", "packs"], ["extra", "loose", "free", "bonus", "packsize", "packing", "pkg", "size"]) : -1;
  const extraQtyIdx = isHeader ? findIdx(["extraqty", "qtyextra", "looseqty", "freeqty", "extraunits", "extra", "loose"], ["packsize"]) : -1;
  const stockIdx = isHeader ? findIdx(["stockbaseunits", "baseunits", "totalunits", "totalstock", "stock"], ["extra", "loose", "packsize"]) : -1;
  const unitIdx = isHeader ? findIdx(["unit", "units", "uom", "sellingunit", "baseunit", "strength", "productsize", "size"], ["pack", "qty", "quantity", "extra", "stock", "total", "min"]) : -1;
  const rackIdx = isHeader ? findIdx(["rackno", "shelfno", "rack", "shelf", "location"], ["box", "bin"]) : -1;
  const boxIdx = isHeader ? findIdx(["boxno", "binno", "box", "bin"], ["rack", "shelf"]) : -1;

  const actualNameIdx = isHeader ? nameIdx : 0;
  const results: ParsedImportRow[] = [];

  dataRows.forEach((cols, idx) => {
    const name = cols[actualNameIdx] || "";
    if (!name) return;

    const supplier = supplierIdx !== -1 ? cols[supplierIdx] || "" : "";
    const invoiceNo = invIdx !== -1 ? cols[invIdx] || "" : "";
    const supplierDate = dateIdx !== -1 ? cols[dateIdx] || "" : "";
    const company = mfrIdx !== -1 ? cols[mfrIdx] || "" : "";
    const drugName = drugIdx !== -1 ? cols[drugIdx] || "" : "";
    const type = typeIdx !== -1 ? cols[typeIdx] || "" : "";
    const category = categoryIdx !== -1 ? cols[categoryIdx] || "" : "";
    const hsn = hsnIdx !== -1 ? normalizeHsnCode(cols[hsnIdx]) : "";
    const pack = packIdx !== -1 ? cols[packIdx] || "" : "";
    const batch = batchIdx !== -1 ? cols[batchIdx] || "" : "";
    const expiry = expIdx !== -1 ? normalizeExpiryDate(cols[expIdx]) : "";

    const mrp = mrpIdx !== -1 ? Number(String(cols[mrpIdx]).replace(/[^0-9.]/g, "")) || 0 : 0;
    const cost = costIdx !== -1 ? Number(String(cols[costIdx]).replace(/[^0-9.]/g, "")) || 0 : 0;
    const gst = gstIdx !== -1 ? Number(String(cols[gstIdx]).replace(/[^0-9.]/g, "")) || 5 : 5;
    const rawQty = qtyPacksIdx !== -1 ? Number(String(cols[qtyPacksIdx]).replace(/[^0-9.]/g, "")) || 0 : 1;
    const rawExtra = extraQtyIdx !== -1 ? Number(String(cols[extraQtyIdx]).replace(/[^0-9.]/g, "")) || 0 : 0;
    const rawStock = stockIdx !== -1 ? Number(String(cols[stockIdx]).replace(/[^0-9.]/g, "")) : undefined;
    const unit = unitIdx !== -1 ? cols[unitIdx] || "" : "";
    const rack = rackIdx !== -1 ? cols[rackIdx] || "" : "";
    const box_no = boxIdx !== -1 ? cols[boxIdx] || "" : "";

    const processed = processImportRow(
      {
        name,
        supplier,
        invoiceNo,
        supplierDate,
        company,
        drugName,
        type,
        category,
        hsn,
        pack,
        batch,
        expiry,
        mrp,
        cost,
        gst,
        qtyPacks: rawQty,
        extraQty: rawExtra,
        importedStock: rawStock,
        unit,
        rack,
        box_no,
        source: "Pasted",
      },
      idx
    );

    results.push(processed);
  });

  return results;
}
