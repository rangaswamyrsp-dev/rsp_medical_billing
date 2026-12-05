// ── Barcode & QR Label Printing Engine & Preset Configurations ───────────────
import { code128Rects } from "@/lib/code128";
import type { Medicine } from "@/lib/store";

export type LabelPresetKey =
  | "roll-38x25-1" // 38mm x 25mm 1 Across (Thermal Roll)
  | "roll-38x25-2" // 38mm x 25mm 2 Across (Dual Roll)
  | "roll-50x25-1" // 50mm x 25mm 1 Across (Thermal Roll)
  | "roll-50x38-1" // 50mm x 38mm 1 Across (Large Thermal Roll)
  | "a4-24"        // A4 Sheet - 24 labels (3x8)
  | "a4-40"        // A4 Sheet - 40 labels (4x10)
  | "a4-65"        // A4 Sheet - 65 labels (5x13)
  | "custom";      // User Defined

export type BarcodeLabelSettings = {
  preset: LabelPresetKey;
  widthMm: number;
  heightMm: number;
  columns: number;
  gapMm: number;
  marginMm: number;
  barcodeType: "code128" | "qr";
  showStoreName: boolean;
  customStoreName: string;
  showMedicineName: boolean;
  showBatch: boolean;
  showExpiry: boolean;
  showMrp: boolean;
  showPacking: boolean;
  showGst: boolean;
  showCodeText: boolean;
  fontSize: "sm" | "md" | "lg";
  barcodeHeightMm: number;
};

export type PresetMeta = {
  key: LabelPresetKey;
  name: string;
  category: "Thermal Roll" | "A4 Sticker Sheet" | "Custom";
  widthMm: number;
  heightMm: number;
  columns: number;
  gapMm: number;
  marginMm: number;
  description: string;
};

export const LABEL_PRESETS: PresetMeta[] = [
  {
    key: "roll-38x25-1",
    name: "38mm × 25mm (Single Roll)",
    category: "Thermal Roll",
    widthMm: 38,
    heightMm: 25,
    columns: 1,
    gapMm: 2,
    marginMm: 1,
    description: "Standard pharmacy thermal roll for small medicine boxes & strips (TSC, Zebra, Xprinter)",
  },
  {
    key: "roll-38x25-2",
    name: "38mm × 25mm (Dual Roll · 2-Across)",
    category: "Thermal Roll",
    widthMm: 38,
    heightMm: 25,
    columns: 2,
    gapMm: 2,
    marginMm: 1,
    description: "Two labels side-by-side on wide continuous thermal roll",
  },
  {
    key: "roll-50x25-1",
    name: "50mm × 25mm (Retail Roll)",
    category: "Thermal Roll",
    widthMm: 50,
    heightMm: 25,
    columns: 1,
    gapMm: 2,
    marginMm: 1.5,
    description: "Retail standard single label roll with clear MRP and Batch details",
  },
  {
    key: "roll-50x38-1",
    name: "50mm × 38mm (Large Roll)",
    category: "Thermal Roll",
    widthMm: 50,
    heightMm: 38,
    columns: 1,
    gapMm: 3,
    marginMm: 2,
    description: "Spacious label with room for medicine name, composition, batch, expiry & MRP",
  },
  {
    key: "a4-24",
    name: "A4 Sheet · 24 Labels (3 × 8)",
    category: "A4 Sticker Sheet",
    widthMm: 64,
    heightMm: 33.8,
    columns: 3,
    gapMm: 2,
    marginMm: 5,
    description: "Standard pre-cut A4 sticker sheet for laser and inkjet printers (24 per sheet)",
  },
  {
    key: "a4-40",
    name: "A4 Sheet · 40 Labels (4 × 10)",
    category: "A4 Sticker Sheet",
    widthMm: 48.5,
    heightMm: 25.4,
    columns: 4,
    gapMm: 1.5,
    marginMm: 4,
    description: "Compact 40-per-page A4 sticker sheet",
  },
  {
    key: "a4-65",
    name: "A4 Sheet · 65 Labels (5 × 13)",
    category: "A4 Sticker Sheet",
    widthMm: 38.1,
    heightMm: 21.2,
    columns: 5,
    gapMm: 1,
    marginMm: 3,
    description: "High-density mini labels for ampoules, vials, and small blister strips",
  },
  {
    key: "custom",
    name: "Custom Dimensions",
    category: "Custom",
    widthMm: 50,
    heightMm: 25,
    columns: 1,
    gapMm: 2,
    marginMm: 1,
    description: "Enter your own label width, height, columns, and margins",
  },
];

export const DEFAULT_BARCODE_LABEL_SETTINGS: BarcodeLabelSettings = {
  preset: "roll-50x25-1",
  widthMm: 50,
  heightMm: 25,
  columns: 1,
  gapMm: 2,
  marginMm: 1.5,
  barcodeType: "code128",
  showStoreName: true,
  customStoreName: "",
  showMedicineName: true,
  showBatch: true,
  showExpiry: true,
  showMrp: true,
  showPacking: true,
  showGst: false,
  showCodeText: true,
  fontSize: "md",
  barcodeHeightMm: 10,
};

const STORAGE_KEY = "rsp_barcode_label_settings_v1";

export function loadBarcodeSettings(): BarcodeLabelSettings {
  if (typeof window === "undefined") return DEFAULT_BARCODE_LABEL_SETTINGS;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULT_BARCODE_LABEL_SETTINGS;
    return {
      ...DEFAULT_BARCODE_LABEL_SETTINGS,
      ...JSON.parse(raw),
      // Medicine ID must always be visible and cannot be disabled
      showCodeText: true,
    };
  } catch {
    return DEFAULT_BARCODE_LABEL_SETTINGS;
  }
}

export function saveBarcodeSettings(settings: BarcodeLabelSettings): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...settings, showCodeText: true }),
    );
  } catch {}
}

export type ResolvedLabelContent = {
  storeName: string | null;
  topMetaText: string | null;
  medicineCode: string;
  medicineName: string | null;
  bottomMetaText: string | null;
  hasTopSection: boolean;
  hasSecondaryBottom: boolean;
  activeLineCount: number;
  storeFontPt: number;
  codeFontPt: number;
  nameFontPt: number;
  metaFontPt: number;
};

/**
 * Shared dynamic resolver for BOTH live preview and thermal print HTML.
 * Ensures OFF elements consume zero layout space and font sizes adapt cleanly
 * to label height and text length without overflowing or hiding the store name.
 */
export function resolveLabelContent(
  m: Medicine,
  s: BarcodeLabelSettings,
  defaultStoreName: string,
): ResolvedLabelContent {
  const rawCode = (m.code || m.id || "MED0001").trim();
  const storeRaw = (s.customStoreName.trim() || defaultStoreName || "MEDICAL STORE").toUpperCase();
  const storeName = s.showStoreName ? storeRaw : null;

  const topMetaParts: string[] = [];
  if (s.showBatch && m.batch?.trim()) topMetaParts.push(`B:${m.batch.trim()}`);
  if (s.showExpiry && m.expiry?.trim()) topMetaParts.push(`EXP:${m.expiry.trim()}`);
  const topMetaText = topMetaParts.length > 0 ? topMetaParts.join(" · ") : null;

  const rawMedName = (m.name || "").trim().toUpperCase();
  const medicineName = s.showMedicineName && rawMedName ? rawMedName : null;

  const botMetaParts: string[] = [];
  if (s.showMrp && m.mrp !== undefined && m.mrp !== null) {
    botMetaParts.push(`MRP ₹${Number(m.mrp).toFixed(2)}`);
  }
  if (s.showPacking && m.pack !== undefined && m.pack !== null && String(m.pack).trim()) {
    botMetaParts.push(`PK:${String(m.pack).trim()}`);
  }
  if (s.showGst && m.gst !== undefined && m.gst !== null) {
    botMetaParts.push(`GST:${Number(m.gst)}%`);
  }
  const bottomMetaText = botMetaParts.length > 0 ? botMetaParts.join(" · ") : null;

  const hasTopSection = Boolean(storeName || topMetaText);
  const hasSecondaryBottom = Boolean(medicineName || bottomMetaText);

  // Medicine ID is ALWAYS present (minimum 1 line)
  let activeLineCount = 1;
  if (storeName) activeLineCount += 1;
  if (topMetaText) activeLineCount += 1;
  if (medicineName) activeLineCount += 1;
  if (bottomMetaText) activeLineCount += 1;

  // Base scale from user font size setting and compact label height/density
  const fontScale = s.fontSize === "sm" ? 0.88 : s.fontSize === "lg" ? 1.12 : 1.0;
  const heightFactor = s.heightMm <= 18 ? 0.72 : s.heightMm <= 22 ? 0.85 : s.heightMm >= 34 ? 1.15 : 1.0;
  const densityFactor = activeLineCount >= 5 && s.heightMm <= 26 ? 0.9 : 1.0;
  const scale = fontScale * heightFactor * densityFactor;

  // Responsive shrink for very long store names so complete name stays on full width without wrapping
  const storeLenFactor =
    storeName && storeName.length > 28
      ? 0.78
      : storeName && storeName.length > 20
        ? 0.88
        : 1.0;

  const nameLenFactor =
    medicineName && medicineName.length > 26
      ? 0.86
      : medicineName && medicineName.length > 18
        ? 0.93
        : 1.0;

  return {
    storeName,
    topMetaText,
    medicineCode: rawCode,
    medicineName,
    bottomMetaText,
    hasTopSection,
    hasSecondaryBottom,
    activeLineCount,
    storeFontPt: +(6.6 * scale * storeLenFactor).toFixed(2),
    codeFontPt: +(7.2 * scale).toFixed(2),
    nameFontPt: +(6.3 * scale * nameLenFactor).toFixed(2),
    metaFontPt: +(5.3 * scale).toFixed(2),
  };
}

function escapeHtml(val: string): string {
  return (val || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/**
 * Builds HTML for a dynamic thermal/sheet barcode label.
 *
 * Sections (automatically collapsed with zero space when elements are OFF):
 *   TOP:    Store Name (full width, centered) + optional Batch/Expiry line
 *   MIDDLE: Large CODE128 barcode (expands to fill remaining height; encodes ONLY Medicine ID)
 *   BOTTOM: Mandatory Medicine ID + optional Medicine Name + optional MRP/Pack/GST line
 */
export function buildSingleLabelHtml(
  m: Medicine,
  s: BarcodeLabelSettings,
  defaultStoreName: string,
  _shopId = "T001",
): string {
  const c = resolveLabelContent(m, s, defaultStoreName);

  const topHtml = c.hasTopSection
    ? `<div class="lbl-top">
        ${c.storeName ? `<div class="lbl-store truncate" style="font-size:${c.storeFontPt}pt">${escapeHtml(c.storeName)}</div>` : ""}
        ${c.topMetaText ? `<div class="lbl-meta truncate" style="font-size:${c.metaFontPt}pt">${escapeHtml(c.topMetaText)}</div>` : ""}
      </div>`
    : "";

  const bottomHtml = `<div class="lbl-bottom">
      <div class="lbl-code truncate" style="font-size:${c.codeFontPt}pt">${escapeHtml(c.medicineCode)}</div>
      ${c.medicineName ? `<div class="lbl-name truncate" style="font-size:${c.nameFontPt}pt">${escapeHtml(c.medicineName)}</div>` : ""}
      ${c.bottomMetaText ? `<div class="lbl-meta lbl-bot-meta truncate" style="font-size:${c.metaFontPt}pt">${escapeHtml(c.bottomMetaText)}</div>` : ""}
    </div>`;

  if (s.barcodeType === "qr") {
    const qrSrc = `https://api.qrserver.com/v1/create-qr-code/?size=200x200&margin=2&qzone=2&data=${encodeURIComponent(c.medicineCode)}`;
    return `
      <div class="lbl-card" style="width:${s.widthMm}mm; height:${s.heightMm}mm;">
        ${topHtml}
        <div class="lbl-center">
          <div class="qr-wrap"><img src="${qrSrc}" alt="QR" class="qr-img" /></div>
        </div>
        ${bottomHtml}
      </div>`;
  }

  // CODE128 SVG with built-in 10X quiet zones and pure white background (encodes ONLY Medicine ID)
  const barcodeHeightPx = 64;
  const rects = code128Rects(c.medicineCode, 260, barcodeHeightPx);

  return `
    <div class="lbl-card" style="width:${s.widthMm}mm; height:${s.heightMm}mm;">
      ${topHtml}
      <div class="lbl-center">
        <svg class="lbl-barcode" viewBox="0 0 260 ${barcodeHeightPx}" preserveAspectRatio="none"
             xmlns="http://www.w3.org/2000/svg" shape-rendering="crispEdges">
          ${rects}
        </svg>
      </div>
      ${bottomHtml}
    </div>`;
}

/**
 * Generates the full printable document HTML and opens the browser print preview.
 */
export function printBarcodeLabels(
  items: { medicine: Medicine; qty: number }[],
  settings: BarcodeLabelSettings,
  defaultStoreName: string,
  shopId = "T001",
): { error?: string } {
  const activeItems = items.filter((it) => it.qty > 0);
  if (activeItems.length === 0) return { error: "No items selected to print (all quantities are 0)" };

  const normalizedSettings: BarcodeLabelSettings = {
    ...settings,
    showCodeText: true,
  };

  const labelsHtml = activeItems
    .flatMap(({ medicine, qty }) =>
      Array.from({ length: qty }).map(() =>
        buildSingleLabelHtml(medicine, normalizedSettings, defaultStoreName, shopId)
      )
    )
    .join("\n");

  const isA4 = normalizedSettings.preset.startsWith("a4");
  const isSingleRoll = !isA4 && normalizedSettings.columns === 1;
  const pageWidthMm =
    normalizedSettings.widthMm * normalizedSettings.columns +
    (normalizedSettings.columns - 1) * normalizedSettings.gapMm +
    (isSingleRoll ? 0 : normalizedSettings.marginMm * 2);

  const pageSizeRule = isA4
    ? `@page { size: A4 portrait; margin: ${normalizedSettings.marginMm}mm; }`
    : isSingleRoll
      ? `@page { size: ${normalizedSettings.widthMm}mm ${normalizedSettings.heightMm}mm; margin: 0mm; }`
      : `@page { size: ${pageWidthMm}mm ${normalizedSettings.heightMm + normalizedSettings.marginMm * 2}mm; margin: ${normalizedSettings.marginMm}mm; }`;

  const cardPadV = Math.max(0.5, Math.min(1.5, normalizedSettings.heightMm <= 18 ? 0.5 : (normalizedSettings.marginMm || 1)));
  const cardPadH = Math.max(0.8, Math.min(2.0, normalizedSettings.widthMm <= 30 ? 0.8 : (normalizedSettings.marginMm || 1.2)));

  const fullHtml = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>Barcode Labels · RSP Medical</title>
  <style>
    ${pageSizeRule}
    *, *::before, *::after {
      box-sizing: border-box;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    html, body {
      margin: 0;
      padding: 0;
      background: #fff;
      color: #000;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif;
    }
    .grid {
      ${isSingleRoll
        ? "display: block;"
        : `display: grid; grid-template-columns: repeat(${normalizedSettings.columns}, ${normalizedSettings.widthMm}mm); gap: ${normalizedSettings.gapMm}mm; justify-content: center;`}
    }
    .lbl-card {
      position: relative;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: space-between;
      gap: 0.3mm;
      overflow: hidden;
      padding: ${cardPadV}mm ${cardPadH}mm;
      text-align: center;
      background: #fff;
      border: 1px dotted #ccc;
      page-break-inside: avoid;
      break-inside: avoid;
      ${isSingleRoll ? "page-break-after: always; break-after: page;" : ""}
    }
    ${isSingleRoll ? `.lbl-card:last-child { page-break-after: auto; break-after: auto; }` : ""}
    @media print {
      .lbl-card { border: ${isA4 ? "0.5px solid transparent" : "none"}; }
    }
    .truncate {
      width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .lbl-top, .lbl-bottom {
      width: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      flex-shrink: 0;
      gap: 0.15mm;
    }
    .lbl-store {
      font-weight: 700;
      letter-spacing: 0.25px;
      line-height: 1.08;
      text-transform: uppercase;
      color: #000;
    }
    .lbl-meta {
      font-weight: 500;
      line-height: 1.08;
      color: #222;
    }
    .lbl-bot-meta {
      font-weight: 600;
      color: #111;
    }
    .lbl-center {
      width: 100%;
      flex: 1 1 auto;
      min-height: 4mm;
      display: flex;
      align-items: center;
      justify-content: center;
      background: #fff;
    }
    .lbl-barcode {
      width: 100%;
      height: 100%;
      display: block;
    }
    .lbl-code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
      font-weight: 700;
      letter-spacing: 0.5px;
      line-height: 1.08;
      color: #000;
    }
    .lbl-name {
      font-weight: 700;
      letter-spacing: 0.15px;
      line-height: 1.08;
      text-transform: uppercase;
      color: #000;
    }
    .qr-wrap {
      display: flex;
      align-items: center;
      justify-content: center;
      height: 100%;
      background: #fff;
    }
    .qr-img {
      height: 100%;
      max-height: ${Math.max(6, normalizedSettings.heightMm - 8)}mm;
      width: auto;
      aspect-ratio: 1 / 1;
      display: block;
      image-rendering: pixelated;
    }
  </style>
</head>
<body>
  <div class="grid">
    ${labelsHtml}
  </div>
  <script>
    window.onload = function() {
      setTimeout(function() {
        window.focus();
        window.print();
      }, 350);
    };
  </script>
</body>
</html>`;

  const w = window.open("", "_blank", "width=850,height=900");
  if (!w) {
    return { error: "Print popup blocked by browser. Please allow popups for printing." };
  }
  w.document.open();
  w.document.write(fullHtml);
  w.document.close();
  return {};
}
