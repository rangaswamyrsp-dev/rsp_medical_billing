// ── Master Data Supabase Service ───────────────────────────────────────────
// Manages master references: Companies, Medicine Types, Dosage Forms, Strength Units.
// Synchronizes with public.master_* tables and provides fallback cache.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from "@/lib/supabase";

export interface MasterCompany {
  id: string;
  name: string;
  code?: string | null;
  country?: string | null;
  created_at?: string;
}

export interface MasterMedicineType {
  id: string;
  name: string;
  description?: string | null;
  created_at?: string;
}

export interface MasterDosageForm {
  id: string;
  name: string;
  code?: string | null;
  created_at?: string;
}

export interface MasterStrengthUnit {
  id: string;
  name: string;
  symbol?: string | null;
  created_at?: string;
}

// ── Default Fallback Seeds ───────────────────────────────────────────────────

export const INITIAL_COMPANIES: MasterCompany[] = [
  { id: "comp-1", name: "Sun Pharma", code: "SUN", country: "India" },
  { id: "comp-2", name: "Cipla", code: "CIPLA", country: "India" },
  { id: "comp-3", name: "Torrent", code: "TORRENT", country: "India" },
  { id: "comp-4", name: "Dr. Reddy's", code: "DRREDDY", country: "India" },
  { id: "comp-5", name: "Mankind", code: "MANKIND", country: "India" },
  { id: "comp-6", name: "Healers Lab", code: "HEALERS", country: "India" },
  { id: "comp-7", name: "Alkem", code: "ALKEM", country: "India" },
  { id: "comp-8", name: "Abbott", code: "ABBOTT", country: "India" },
  { id: "comp-9", name: "Lupin", code: "LUPIN", country: "India" },
  { id: "comp-10", name: "Zydus", code: "ZYDUS", country: "India" },
];

export const INITIAL_MEDICINE_TYPES: MasterMedicineType[] = [
  { id: "type-1", name: "Tablet", description: "Solid dosage form" },
  { id: "type-2", name: "Capsule", description: "Enclosed solid dosage" },
  { id: "type-3", name: "Syrup", description: "Liquid oral formulation" },
  { id: "type-4", name: "Injection", description: "Parenteral sterile liquid" },
  { id: "type-5", name: "Ointment", description: "Semi-solid topical application" },
  { id: "type-6", name: "Drops", description: "Ophthalmic or pediatric drops" },
  { id: "type-7", name: "Powder", description: "Dry reconstitutable powder" },
  { id: "type-8", name: "Gel", description: "Clear topical hydrogel" },
  { id: "type-9", name: "Inhaler", description: "Aerosolized respiratory agent" },
  { id: "type-10", name: "Lotion", description: "Topical skin liquid" },
];

export const INITIAL_DOSAGE_FORMS: MasterDosageForm[] = [
  { id: "form-1", name: "Film Coated Tablet", code: "FCT" },
  { id: "form-2", name: "Hard Gelatin Oral Capsule", code: "HGOC" },
  { id: "form-3", name: "Hard Gelatin Capsule", code: "HGC" },
  { id: "form-4", name: "Enteric Coated Capsule", code: "ECC" },
  { id: "form-5", name: "Effervescent Tablet", code: "ET" },
  { id: "form-6", name: "Sustained Release Tablet", code: "SR" },
  { id: "form-7", name: "Oral Suspension", code: "OS" },
  { id: "form-8", name: "Dispersible Tablet", code: "DT" },
  { id: "form-9", name: "Chewable Tablet", code: "CT" },
  { id: "form-10", name: "Sterile Solution", code: "SOL" },
];

export const INITIAL_STRENGTH_UNITS: MasterStrengthUnit[] = [
  { id: "unit-1", name: "Milligram", symbol: "mg" },
  { id: "unit-2", name: "Gram", symbol: "g" },
  { id: "unit-3", name: "Microgram", symbol: "mcg" },
  { id: "unit-4", name: "Milliliter", symbol: "ml" },
  { id: "unit-5", name: "Percent Weight/Volume", symbol: "% w/v" },
  { id: "unit-6", name: "Percent Weight/Weight", symbol: "% w/w" },
  { id: "unit-7", name: "International Unit", symbol: "IU" },
  { id: "unit-8", name: "Milligram per Milliliter", symbol: "mg/ml" },
];

// ── Cache Utilities ──────────────────────────────────────────────────────────

function getLocal<T>(key: string, fallback: T[]): T[] {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch {
    // fallback
  }
  return fallback;
}

function setLocal<T>(key: string, data: T[]) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch {
    // ignore
  }
}

// ── Companies API ────────────────────────────────────────────────────────────

export async function fetchMasterCompanies(): Promise<MasterCompany[]> {
  try {
    const { data, error } = await supabase
      .from("master_companies")
      .select("*")
      .order("name", { ascending: true });

    if (!error && data && data.length > 0) {
      setLocal("master_companies_cache", data);
      return data as MasterCompany[];
    }
  } catch (err) {
    console.warn("[master] fetchMasterCompanies remote failed, using cache:", err);
  }
  return getLocal("master_companies_cache", INITIAL_COMPANIES);
}

export async function createMasterCompany(
  payload: Omit<MasterCompany, "id" | "created_at">
): Promise<{ success: boolean; data?: MasterCompany; error?: string }> {
  try {
    const { data, error } = await supabase
      .from("master_companies")
      .insert([payload])
      .select()
      .single();

    if (!error && data) {
      const current = getLocal("master_companies_cache", INITIAL_COMPANIES);
      setLocal("master_companies_cache", [...current, data]);
      return { success: true, data: data as MasterCompany };
    }
    if (error) return { success: false, error: error.message };
  } catch (err: any) {
    console.warn("[master] createMasterCompany remote failed, using local:", err);
  }

  // Local fallback
  const newEntry: MasterCompany = {
    id: `comp-${Date.now()}`,
    ...payload,
    created_at: new Date().toISOString(),
  };
  const current = getLocal("master_companies_cache", INITIAL_COMPANIES);
  setLocal("master_companies_cache", [...current, newEntry]);
  return { success: true, data: newEntry };
}

export async function deleteMasterCompany(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from("master_companies")
      .delete()
      .eq("id", id);
    if (error) return { success: false, error: error.message };
  } catch (err: any) {
    console.warn("[master] deleteMasterCompany remote failed:", err);
  }

  const current = getLocal("master_companies_cache", INITIAL_COMPANIES);
  setLocal("master_companies_cache", current.filter((c) => c.id !== id));
  return { success: true };
}

// ── Medicine Types API ───────────────────────────────────────────────────────

export async function fetchMasterMedicineTypes(): Promise<MasterMedicineType[]> {
  try {
    const { data, error } = await supabase
      .from("master_medicine_types")
      .select("*")
      .order("name", { ascending: true });

    if (!error && data && data.length > 0) {
      setLocal("master_types_cache", data);
      return data as MasterMedicineType[];
    }
  } catch (err) {
    console.warn("[master] fetchMasterMedicineTypes remote failed, using cache:", err);
  }
  return getLocal("master_types_cache", INITIAL_MEDICINE_TYPES);
}

export async function createMasterMedicineType(
  payload: Omit<MasterMedicineType, "id" | "created_at">
): Promise<{ success: boolean; data?: MasterMedicineType; error?: string }> {
  try {
    const { data, error } = await supabase
      .from("master_medicine_types")
      .insert([payload])
      .select()
      .single();

    if (!error && data) {
      const current = getLocal("master_types_cache", INITIAL_MEDICINE_TYPES);
      setLocal("master_types_cache", [...current, data]);
      return { success: true, data: data as MasterMedicineType };
    }
    if (error) return { success: false, error: error.message };
  } catch (err: any) {
    console.warn("[master] createMasterMedicineType remote failed:", err);
  }

  const newEntry: MasterMedicineType = {
    id: `type-${Date.now()}`,
    ...payload,
    created_at: new Date().toISOString(),
  };
  const current = getLocal("master_types_cache", INITIAL_MEDICINE_TYPES);
  setLocal("master_types_cache", [...current, newEntry]);
  return { success: true, data: newEntry };
}

export async function deleteMasterMedicineType(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from("master_medicine_types")
      .delete()
      .eq("id", id);
    if (error) return { success: false, error: error.message };
  } catch (err: any) {
    console.warn("[master] deleteMasterMedicineType remote failed:", err);
  }

  const current = getLocal("master_types_cache", INITIAL_MEDICINE_TYPES);
  setLocal("master_types_cache", current.filter((c) => c.id !== id));
  return { success: true };
}

// ── Dosage Forms API ─────────────────────────────────────────────────────────

export async function fetchMasterDosageForms(): Promise<MasterDosageForm[]> {
  try {
    const { data, error } = await supabase
      .from("master_dosage_forms")
      .select("*")
      .order("name", { ascending: true });

    if (!error && data && data.length > 0) {
      setLocal("master_dosage_forms_cache", data);
      return data as MasterDosageForm[];
    }
  } catch (err) {
    console.warn("[master] fetchMasterDosageForms remote failed, using cache:", err);
  }
  return getLocal("master_dosage_forms_cache", INITIAL_DOSAGE_FORMS);
}

export async function createMasterDosageForm(
  payload: Omit<MasterDosageForm, "id" | "created_at">
): Promise<{ success: boolean; data?: MasterDosageForm; error?: string }> {
  try {
    const { data, error } = await supabase
      .from("master_dosage_forms")
      .insert([payload])
      .select()
      .single();

    if (!error && data) {
      const current = getLocal("master_dosage_forms_cache", INITIAL_DOSAGE_FORMS);
      setLocal("master_dosage_forms_cache", [...current, data]);
      return { success: true, data: data as MasterDosageForm };
    }
    if (error) return { success: false, error: error.message };
  } catch (err: any) {
    console.warn("[master] createMasterDosageForm remote failed:", err);
  }

  const newEntry: MasterDosageForm = {
    id: `form-${Date.now()}`,
    ...payload,
    created_at: new Date().toISOString(),
  };
  const current = getLocal("master_dosage_forms_cache", INITIAL_DOSAGE_FORMS);
  setLocal("master_dosage_forms_cache", [...current, newEntry]);
  return { success: true, data: newEntry };
}

export async function deleteMasterDosageForm(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from("master_dosage_forms")
      .delete()
      .eq("id", id);
    if (error) return { success: false, error: error.message };
  } catch (err: any) {
    console.warn("[master] deleteMasterDosageForm remote failed:", err);
  }

  const current = getLocal("master_dosage_forms_cache", INITIAL_DOSAGE_FORMS);
  setLocal("master_dosage_forms_cache", current.filter((c) => c.id !== id));
  return { success: true };
}

// ── Strength Units API ───────────────────────────────────────────────────────

export async function fetchMasterStrengthUnits(): Promise<MasterStrengthUnit[]> {
  try {
    const { data, error } = await supabase
      .from("master_strength_units")
      .select("*")
      .order("name", { ascending: true });

    if (!error && data && data.length > 0) {
      setLocal("master_strength_units_cache", data);
      return data as MasterStrengthUnit[];
    }
  } catch (err) {
    console.warn("[master] fetchMasterStrengthUnits remote failed, using cache:", err);
  }
  return getLocal("master_strength_units_cache", INITIAL_STRENGTH_UNITS);
}

export async function createMasterStrengthUnit(
  payload: Omit<MasterStrengthUnit, "id" | "created_at">
): Promise<{ success: boolean; data?: MasterStrengthUnit; error?: string }> {
  try {
    const { data, error } = await supabase
      .from("master_strength_units")
      .insert([payload])
      .select()
      .single();

    if (!error && data) {
      const current = getLocal("master_strength_units_cache", INITIAL_STRENGTH_UNITS);
      setLocal("master_strength_units_cache", [...current, data]);
      return { success: true, data: data as MasterStrengthUnit };
    }
    if (error) return { success: false, error: error.message };
  } catch (err: any) {
    console.warn("[master] createMasterStrengthUnit remote failed:", err);
  }

  const newEntry: MasterStrengthUnit = {
    id: `unit-${Date.now()}`,
    ...payload,
    created_at: new Date().toISOString(),
  };
  const current = getLocal("master_strength_units_cache", INITIAL_STRENGTH_UNITS);
  setLocal("master_strength_units_cache", [...current, newEntry]);
  return { success: true, data: newEntry };
}

export async function deleteMasterStrengthUnit(
  id: string
): Promise<{ success: boolean; error?: string }> {
  try {
    const { error } = await supabase
      .from("master_strength_units")
      .delete()
      .eq("id", id);
    if (error) return { success: false, error: error.message };
  } catch (err: any) {
    console.warn("[master] deleteMasterStrengthUnit remote failed:", err);
  }

  const current = getLocal("master_strength_units_cache", INITIAL_STRENGTH_UNITS);
  setLocal("master_strength_units_cache", current.filter((c) => c.id !== id));
  return { success: true };
}
