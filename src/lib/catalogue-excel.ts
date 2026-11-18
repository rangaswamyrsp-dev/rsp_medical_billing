// ── Global Medicine Catalogue Excel Service ────────────────────────────────
//
// Handles template generation, parsing, validation, duplicate detection,
// export, and error report generation for the 18-column medicine catalogue.
// ─────────────────────────────────────────────────────────────────────────────

import * as XLSX from "xlsx";
import type { CatalogueMedicine } from "@/lib/catalogue-supabase";

// ── Exact 18 Business Columns in Ordered Sequence ─────────────────────────────
export const CATALOGUE_EXCEL_COLUMNS = [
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
] as const;

export interface CatalogueImportValidationResult {
  validRows: CatalogueMedicine[];
  duplicateRows: { medicine: CatalogueMedicine; reason: string; rowNumber: number }[];
  invalidRows: { rowNumber: number; raw: any; errors: string[] }[];
  totalRows: number;
}

// ── 1. Generate & Download Template ──────────────────────────────────────────

export function downloadCatalogueTemplate(): void {
  const sampleRows = [
    {
      "Medicine ID": "B10-MED-05627",
      "Brand Name": "AB Phylline Capsule",
      "Types": "Capsule",
      "Drug Composition": "Acebrophylline (100 mg)",
      "Strength": "100 mg",
      "Component in Pack": "Single Active Ingredient",
      "Dosage Form": "Hard Gelatin Oral Capsule",
      "Ethical / Generic Classification": "Ethical / Branded",
      "Prescription Requirement": "Rx",
      "Pack Size": "15 capsules",
      "Pack Unit": "1 strip",
      "MRP (INR)": 215.5,
      "Manufacturer": "Sun Pharmaceutical Industries Ltd",
      "Marketing Company": "Sun Pharmaceutical Industries Ltd",
      "Therapeutic Class": "Respiratory / Bronchodilator",
      "Listing Status": "Active",
      "Source URL": "https://www.1mg.com/drugs/ab-phylline-capsule-938551",
      "Image Link": "https://onemg.gumlet.io/image/upload/b10_05627.jpg",
    },
    {
      "Medicine ID": "B10-MED-05628",
      "Brand Name": "Azithro 500 Tablet",
      "Types": "Tablet",
      "Drug Composition": "Azithromycin (500 mg)",
      "Strength": "500 mg",
      "Component in Pack": "Single Active Ingredient",
      "Dosage Form": "Film Coated Tablet",
      "Ethical / Generic Classification": "Generic",
      "Prescription Requirement": "Schedule H",
      "Pack Size": "3 tablets",
      "Pack Unit": "1 strip",
      "MRP (INR)": 71.0,
      "Manufacturer": "Cipla Ltd",
      "Marketing Company": "Cipla Ltd",
      "Therapeutic Class": "Anti-Infectives / Macrolides",
      "Listing Status": "Active",
      "Source URL": "",
      "Image Link": "",
    },
    {
      "Medicine ID": "B10-MED-05629",
      "Brand Name": "Cilacar 10 Tablet",
      "Types": "Tablet",
      "Drug Composition": "Cilnidipine (10 mg)",
      "Strength": "10 mg",
      "Component in Pack": "Single Active Ingredient",
      "Dosage Form": "Tablet",
      "Ethical / Generic Classification": "Ethical / Branded",
      "Prescription Requirement": "Rx",
      "Pack Size": "10 tablets",
      "Pack Unit": "1 strip",
      "MRP (INR)": 102.3,
      "Manufacturer": "Torrent Pharmaceuticals Ltd",
      "Marketing Company": "Torrent Pharmaceuticals Ltd",
      "Therapeutic Class": "Cardiovascular / Antihypertensive",
      "Listing Status": "Active",
      "Source URL": "",
      "Image Link": "",
    },
  ];

  const ws = XLSX.utils.json_to_sheet(sampleRows, { header: [...CATALOGUE_EXCEL_COLUMNS] });

  // Column width configuration
  ws["!cols"] = [
    { wch: 16 }, // Medicine ID
    { wch: 26 }, // Brand Name
    { wch: 14 }, // Types
    { wch: 32 }, // Drug Composition
    { wch: 14 }, // Strength
    { wch: 22 }, // Component in Pack
    { wch: 20 }, // Dosage Form
    { wch: 24 }, // Ethical / Generic Classification
    { wch: 22 }, // Prescription Requirement
    { wch: 14 }, // Pack Size
    { wch: 14 }, // Pack Unit
    { wch: 12 }, // MRP (INR)
    { wch: 28 }, // Manufacturer
    { wch: 28 }, // Marketing Company
    { wch: 26 }, // Therapeutic Class
    { wch: 14 }, // Listing Status
    { wch: 28 }, // Source URL
    { wch: 28 }, // Image Link
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Catalogue_Template");

  XLSX.writeFile(wb, "RSP_Medicine_Catalogue_18Col_Template.xlsx");
}

// ── 2. Helper to normalize headers ───────────────────────────────────────────

function normalizeHeaderKey(key: string): string {
  return key
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .trim();
}

// ── 3. Parse and Validate Uploaded File ────────────────────────────────────────

export async function parseCatalogueExcelFile(
  file: File,
  existingIds: Set<string> = new Set()
): Promise<CatalogueImportValidationResult> {
  const buffer = await file.arrayBuffer();
  const wb = XLSX.read(buffer, { type: "array" });
  const sheetName = wb.SheetNames[0];
  const sheet = wb.Sheets[sheetName];

  if (!sheet) {
    throw new Error("Uploaded workbook contains no readable sheets.");
  }

  const rawRows: any[] = XLSX.utils.sheet_to_json(sheet, { defval: "" });

  const validRows: CatalogueMedicine[] = [];
  const duplicateRows: { medicine: CatalogueMedicine; reason: string; rowNumber: number }[] = [];
  const errorRowsList: { rowNumber: number; raw: any; errors: string[] }[] = [];
  const seenInFileIds = new Set<string>();

  rawRows.forEach((row, idx) => {
    const rowNum = idx + 2; // Row 1 is header
    const normalized: Record<string, any> = {};

    Object.keys(row).forEach((k) => {
      normalized[normalizeHeaderKey(k)] = String(row[k] ?? "").trim();
    });

    const getVal = (...keys: string[]) => {
      for (const k of keys) {
        const norm = normalizeHeaderKey(k);
        if (normalized[norm]) return normalized[norm];
      }
      return "";
    };

    let medicineId = getVal("Medicine ID", "medicine_id", "id", "code");
    const brandName = getVal("Brand Name", "brand_name", "name", "medicine_name");
    const types = getVal("Types", "type", "category");
    const drugComposition = getVal("Drug Composition", "drug_composition", "composition", "salt", "generic_name");
    const strength = getVal("Strength", "potency", "dose");
    const componentInPack = getVal("Component in Pack", "component_in_pack", "component", "components");
    const dosageForm = getVal("Dosage Form", "Dosage Form (Type)", "dosage_form", "form", "dosageformtype");
    let classification = getVal(
      "Ethical / Generic Classification",
      "Ethical/Generic Classification",
      "Classification",
      "ethical_generic_classification",
      "class"
    );
    const prescriptionReq = getVal(
      "Prescription Requirement",
      "prescription_requirement",
      "prescription",
      "rx_otc",
      "schedule"
    );
    const packSize = getVal("Pack Size", "pack_size", "pack");
    const packUnit = getVal("Pack Unit", "pack_unit", "unit");
    const rawMrp = getVal("MRP (INR)", "mrp_inr", "mrp", "price", "rate");
    const manufacturer = getVal("Manufacturer", "mfr");
    const marketingCompany = getVal("Marketing Company", "marketing_company", "marketer");
    const therapeuticClass = getVal(
      "Therapeutic Class",
      "therapeutic_class",
      "therapeutic",
      "therapy",
      "pharmacology"
    );
    const listingStatus = getVal("Listing Status", "listing_status", "status");
    const sourceUrl = getVal("Source URL", "source_url", "source", "sourceurl");
    const imageLink = getVal("Image Link", "image_link", "image", "photo", "imagelink");

    // Standardize classification
    if (classification) {
      if (/generic/i.test(classification)) classification = "Generic";
      else if (/ethical/i.test(classification)) classification = "Ethical";
    }

    const errors: string[] = [];

    if (!brandName) errors.push("Missing Brand Name");

    // MRP Validation (Optional, non-negative numeric)
    let parsedMrp: number | null = null;
    if (rawMrp) {
      const cleanMrp = Number(rawMrp.replace(/[^0-9.]/g, ""));
      if (isNaN(cleanMrp) || cleanMrp < 0) {
        errors.push(`Invalid MRP value: "${rawMrp}" (must be a positive number)`);
      } else {
        parsedMrp = Math.round(cleanMrp * 100) / 100;
      }
    }

    // Auto-generate Medicine ID if missing
    if (!medicineId) {
      const brandPrefix = brandName.replace(/[^a-zA-Z0-9]/g, "").slice(0, 4).toUpperCase() || "MED";
      medicineId = `CAT-${brandPrefix}-${Date.now().toString().slice(-6)}${idx}`;
    }

    const medicineObj: CatalogueMedicine = {
      medicine_id: medicineId,
      brand_name: brandName,
      types: types || null,
      drug_composition: drugComposition || null,
      strength: strength || null,
      component_in_pack: componentInPack || null,
      dosage_form: dosageForm || null,
      ethical_generic_classification: classification || "Ethical",
      prescription_requirement: prescriptionReq || null,
      pack_size: packSize || null,
      pack_unit: packUnit || null,
      mrp_inr: parsedMrp,
      manufacturer: manufacturer || null,
      marketing_company: marketingCompany || null,
      therapeutic_class: therapeuticClass || null,
      listing_status: listingStatus || "Active",
      source_url: sourceUrl ? sourceUrl.trim() : null,
      image_link: imageLink ? imageLink.trim() : null,
      company_name: marketingCompany || manufacturer || brandName, // Legacy DB compatibility
      is_active: true,
      is_imported: true,
      is_edited: false,
      is_deleted: false,
    };

    if (errors.length > 0) {
      errorRowsList.push({ rowNumber: rowNum, raw: row, errors });
      return;
    }

    // Duplicate Detection
    const idKey = medicineId.toLowerCase();
    if (seenInFileIds.has(idKey)) {
      duplicateRows.push({
        medicine: medicineObj,
        reason: `Duplicate Medicine ID "${medicineId}" within the uploaded file`,
        rowNumber: rowNum,
      });
      return;
    }

    if (existingIds.has(idKey)) {
      duplicateRows.push({
        medicine: medicineObj,
        reason: `Medicine ID "${medicineId}" already exists in the database catalogue`,
        rowNumber: rowNum,
      });
      return;
    }

    seenInFileIds.add(idKey);
    validRows.push(medicineObj);
  });

  return {
    validRows,
    duplicateRows,
    invalidRows: errorRowsList,
    totalRows: rawRows.length,
  };
}

// ── 4. Export to Excel (18 Columns in Exact Sequence) ─────────────────────────

export function exportCatalogueToExcel(records: CatalogueMedicine[], filename?: string): void {
  const rows = records.map((m) => ({
    "Medicine ID": m.medicine_id,
    "Brand Name": m.brand_name,
    "Types": m.types || "",
    "Drug Composition": m.drug_composition || "",
    "Strength": m.strength || "",
    "Component in Pack": m.component_in_pack || "",
    "Dosage Form": m.dosage_form || "",
    "Ethical / Generic Classification": m.ethical_generic_classification || "",
    "Prescription Requirement": m.prescription_requirement || "",
    "Pack Size": m.pack_size || "",
    "Pack Unit": m.pack_unit || "",
    "MRP (INR)": m.mrp_inr !== undefined && m.mrp_inr !== null ? m.mrp_inr : "",
    "Manufacturer": m.manufacturer || "",
    "Marketing Company": m.marketing_company || "",
    "Therapeutic Class": m.therapeutic_class || "",
    "Listing Status": m.listing_status || "",
    "Source URL": m.source_url || "",
    "Image Link": m.image_link || "",
  }));

  const ws = XLSX.utils.json_to_sheet(rows, { header: [...CATALOGUE_EXCEL_COLUMNS] });
  ws["!cols"] = [
    { wch: 16 },
    { wch: 26 },
    { wch: 14 },
    { wch: 32 },
    { wch: 14 },
    { wch: 22 },
    { wch: 20 },
    { wch: 24 },
    { wch: 22 },
    { wch: 14 },
    { wch: 14 },
    { wch: 12 },
    { wch: 28 },
    { wch: 28 },
    { wch: 26 },
    { wch: 14 },
    { wch: 28 },
    { wch: 28 },
  ];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Catalogue");

  const name = filename || `RSP_Medicine_Catalogue_18Col_${new Date().toISOString().slice(0, 10)}.xlsx`;
  XLSX.writeFile(wb, name);
}

// ── 5. Export Import Error Report ─────────────────────────────────────────────

export function exportImportErrorReport(
  invalidRows: { rowNumber: number; raw: any; errors: string[] }[],
  duplicateRows: { medicine: CatalogueMedicine; reason: string; rowNumber: number }[]
): void {
  const rows: any[] = [];

  invalidRows.forEach((item) => {
    rows.push({
      "Row Number": item.rowNumber,
      "Error Type": "Validation Error",
      "Reason": item.errors.join("; "),
      "Medicine ID": item.raw["Medicine ID"] || item.raw["medicine_id"] || "",
      "Brand Name": item.raw["Brand Name"] || item.raw["brand_name"] || "",
    });
  });

  duplicateRows.forEach((item) => {
    rows.push({
      "Row Number": item.rowNumber,
      "Error Type": "Duplicate Record",
      "Reason": item.reason,
      "Medicine ID": item.medicine.medicine_id,
      "Brand Name": item.medicine.brand_name,
    });
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Import Errors");
  XLSX.writeFile(wb, `Catalogue_Import_Errors_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
