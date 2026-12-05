/**
 * ISO/IEC 15417 Code 128-B encoder & decoder producing crisp, scanner-compliant
 * bar/space module sequences with mandatory 10X quiet zones.
 */
const PATTERNS = [
  "212222","222122","222221","121223","121322","131222","122213","122312","132212","221213",
  "221312","231212","112232","122132","122231","113222","123122","123221","223211","221132",
  "221231","213212","223112","312131","311222","321122","321221","312212","322112","322211",
  "212123","212321","232121","111323","131123","131321","112313","132113","132311","211313",
  "231113","231311","112133","112331","132131","113123","113321","133121","313121","211331",
  "231131","213113","213311","213131","311123","311321","331121","312113","312311","332111",
  "314111","221411","431111","111224","111422","121124","121421","141122","141221","112214",
  "112412","122114","122411","142112","142211","241211","221114","413111","241112","134111",
  "111242","121142","121241","114212","124112","124211","411212","421112","421211","212141",
  "214121","412121","111143","111341","131141","114113","114311","411113","411311","113141",
  "114131","311141","411131","211412","211214","211232","233111",
];

export const CODE128_QUIET_MODULES = 10;

export type Module = { w: number; solid: boolean };

/** Normalize payload strictly to printable ASCII without mutating identifier characters. */
export function normalizeBarcodePayload(input: string): string {
  return (input || "").trim().replace(/[^\x20-\x7E]/g, "").slice(0, 64) || "0";
}

export function code128b(input: string): Module[] {
  const text = normalizeBarcodePayload(input);
  const values: number[] = [];
  for (const ch of text) values.push(ch.charCodeAt(0) - 32);

  const START_B = 104;
  let sum = START_B;
  values.forEach((v, i) => { sum += v * (i + 1); });
  const check = sum % 103;

  const seq = [START_B, ...values, check, 106];
  const mods: Module[] = [];
  for (const code of seq) {
    const p = PATTERNS[code];
    for (let i = 0; i < p.length; i++) mods.push({ w: Number(p[i]), solid: i % 2 === 0 });
  }
  // Trailing termination bar of stop pattern (2 modules)
  mods.push({ w: 2, solid: true });
  return mods;
}

/**
 * Returns layout geometry for Code 128-B including 10X left/right quiet zones.
 */
export function code128Layout(code: string, width: number) {
  const mods = code128b(code);
  const symbolModules = mods.reduce((n, m) => n + m.w, 0);
  const totalModules = symbolModules + CODE128_QUIET_MODULES * 2;
  const unit = width / totalModules;
  return { mods, symbolModules, totalModules, unit, quietWidth: CODE128_QUIET_MODULES * unit };
}

/**
 * SVG markup string with pure white background, 10X left/right quiet zones,
 * and crisp #000000 bars for physical USB/Bluetooth barcode scanners.
 */
export function code128Rects(code: string, width: number, height: number): string {
  const { mods, unit, quietWidth } = code128Layout(code, width);
  let x = quietWidth;
  let out = `<rect x="0" y="0" width="${width}" height="${height}" fill="#ffffff"/>`;
  for (const m of mods) {
    const w = m.w * unit;
    if (m.solid) {
      out += `<rect x="${x.toFixed(3)}" y="0" width="${w.toFixed(3)}" height="${height}" fill="#000000"/>`;
    }
    x += w;
  }
  return out;
}

/**
 * Decode a Code 128-B module sequence back into its exact string payload,
 * verifying Start-B, modulo-103 checksum, and Stop pattern.
 * Returns null if invalid.
 */
export function decodeCode128b(mods: Module[]): string | null {
  if (!Array.isArray(mods) || mods.length < 19) return null;

  // Each symbol except Stop (7 modules) has 6 modules; total = 6*k + 7
  const bodyLen = mods.length - 7;
  if (bodyLen <= 0 || bodyLen % 6 !== 0) return null;

  const symbols: number[] = [];
  for (let i = 0; i < bodyLen; i += 6) {
    const chunk = mods.slice(i, i + 6);
    if (!chunk.every((m, idx) => m.solid === (idx % 2 === 0))) return null;
    const pat = chunk.map((m) => String(m.w)).join("");
    const code = PATTERNS.indexOf(pat);
    if (code === -1) return null;
    symbols.push(code);
  }

  // Verify Stop pattern (106 + final 2-module bar)
  const stopChunk = mods.slice(bodyLen);
  if (
    stopChunk.length !== 7 ||
    !stopChunk.every((m, idx) => m.solid === (idx % 2 === 0)) ||
    stopChunk.map((m) => String(m.w)).join("") !== "2331112"
  ) {
    return null;
  }

  // Verify Start-B (104) + at least 1 data char + checksum
  if (symbols.length < 3 || symbols[0] !== 104) return null;

  const checkSymbol = symbols[symbols.length - 1];
  const dataSymbols = symbols.slice(1, -1);

  let sum = 104;
  dataSymbols.forEach((v, idx) => {
    sum += v * (idx + 1);
  });
  if (sum % 103 !== checkSymbol) return null;

  let decoded = "";
  for (const val of dataSymbols) {
    if (val < 0 || val > 95) return null;
    decoded += String.fromCharCode(val + 32);
  }
  return decoded;
}

/**
 * Decode Code 128-B directly from SVG `<rect>` markup produced by `code128Rects`.
 */
export function decodeCode128Svg(svgMarkup: string): string | null {
  const rectRegex = /<rect\b[^>]*x="([^"]+)"[^>]*width="([^"]+)"[^>]*fill="([^"]+)"[^>]*\/?>/gi;
  const bars: Array<{ x: number; w: number }> = [];
  let match: RegExpExecArray | null;
  while ((match = rectRegex.exec(svgMarkup)) !== null) {
    const x = parseFloat(match[1]);
    const w = parseFloat(match[2]);
    const fill = match[3].toLowerCase();
    if (fill === "#000" || fill === "#000000" || fill === "black") {
      bars.push({ x, w });
    }
  }
  if (bars.length < 4) return null;
  bars.sort((a, b) => a.x - b.x);

  // Build alternating bar/space widths between consecutive black bars
  const gaps: number[] = [];
  for (let i = 0; i < bars.length; i++) {
    gaps.push(bars[i].w);
    if (i < bars.length - 1) {
      gaps.push(bars[i + 1].x - (bars[i].x + bars[i].w));
    }
  }

  // Unit module width X = minimum positive width among bars and spaces
  const unit = Math.min(...gaps.filter((g) => g > 0.001));
  if (!isFinite(unit) || unit <= 0) return null;

  const mods: Module[] = gaps.map((g, idx) => ({
    w: Math.round(g / unit),
    solid: idx % 2 === 0,
  }));

  return decodeCode128b(mods);
}
