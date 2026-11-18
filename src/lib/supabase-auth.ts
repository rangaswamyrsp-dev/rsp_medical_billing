import { supabase } from "@/lib/supabase";
import { type ReferralPartner } from "@/lib/admin-partner-supabase";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: "superadmin" | "admin";
}

export interface PartnerUserSession extends ReferralPartner {
  must_change_password?: boolean;
  password_setup_status?: string;
  temp_password_expires_at?: string;
}

const ADMIN_SESSION_CACHE = "rsp_admin_auth_cached";
const PARTNER_SESSION_CACHE = "rsp_partner_auth_cached";

// ── ADMIN AUTHENTICATION ───────────────────────────────────────────────────

/**
 * Authenticates Main Admin strictly via Supabase Auth + public.portal_admin_users.
 * No hardcoded passwords, no email allowlists, no offline bypass.
 */
export async function adminSignIn(
  email: string,
  pass: string,
  remember: boolean = true,
): Promise<{ success: boolean; user?: AdminUser; error?: string }> {
  const cleanEmail = email.trim().toLowerCase();

  try {
    // 1. Authenticate with Supabase Auth
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: cleanEmail,
      password: pass,
    });

    if (authError || !authData.user) {
      return {
        success: false,
        error: authError?.message || "Invalid administrator email or password.",
      };
    }

    // 2. Strict database authorization via portal_admin_users (user_id = auth.uid(), is_active = true)
    const { data: adminRow, error: adminErr } = await supabase
      .from("portal_admin_users")
      .select("user_id, admin_name, is_active")
      .eq("user_id", authData.user.id)
      .eq("is_active", true)
      .maybeSingle();

    if (adminErr || !adminRow) {
      // User authenticated via Supabase but is NOT registered as an active Main Admin
      await supabase.auth.signOut();
      return {
        success: false,
        error: "Access denied. Your account is not registered as an active Main Administrator in portal_admin_users.",
      };
    }

    const adminUser: AdminUser = {
      id: adminRow.user_id,
      email: cleanEmail,
      name: adminRow.admin_name || "Administrator",
      role: "superadmin",
    };

    cacheAdminSession(adminUser, remember);
    return { success: true, user: adminUser };
  } catch (err: any) {
    console.error("[AdminAuth] Sign-in error:", err);
    return {
      success: false,
      error: err.message || "An unexpected error occurred during administrator authentication.",
    };
  }
}

function cacheAdminSession(user: AdminUser, remember: boolean) {
  if (typeof window === "undefined") return;
  const serialized = JSON.stringify(user);
  if (remember) {
    localStorage.setItem(ADMIN_SESSION_CACHE, serialized);
  } else {
    sessionStorage.setItem(ADMIN_SESSION_CACHE, serialized);
  }
}

export function getAdminSession(): AdminUser | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(ADMIN_SESSION_CACHE) || sessionStorage.getItem(ADMIN_SESSION_CACHE);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AdminUser;
  } catch {
    return null;
  }
}

/**
 * Server-verified session check for Main Admin routes (/superadmin).
 * Validates active Supabase session and re-verifies public.portal_admin_users.
 */
export async function verifyAdminSession(): Promise<AdminUser | null> {
  if (typeof window === "undefined") return null;

  try {
    const { data: { session }, error: sessionErr } = await supabase.auth.getSession();
    if (sessionErr || !session?.user) {
      clearAdminSession();
      return null;
    }

    // Verify active status in portal_admin_users
    const { data: adminRow, error: adminErr } = await supabase
      .from("portal_admin_users")
      .select("user_id, admin_name, is_active")
      .eq("user_id", session.user.id)
      .eq("is_active", true)
      .maybeSingle();

    if (adminErr || !adminRow) {
      await supabase.auth.signOut();
      clearAdminSession();
      return null;
    }

    const adminUser: AdminUser = {
      id: adminRow.user_id,
      email: session.user.email || "",
      name: adminRow.admin_name || "Administrator",
      role: "superadmin",
    };

    cacheAdminSession(adminUser, true);
    return adminUser;
  } catch (err) {
    console.warn("[AdminAuth] Verify session error:", err);
    return null;
  }
}

export async function adminSignOut(): Promise<void> {
  try {
    await supabase.auth.signOut();
  } catch {
    // Ignore signOut network errors
  }
  clearAdminSession();
}

function clearAdminSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(ADMIN_SESSION_CACHE);
  sessionStorage.removeItem(ADMIN_SESSION_CACHE);
}

// ── PARTNER AUTHENTICATION ─────────────────────────────────────────────────

/**
 * Authenticates Referral Partner via Supabase Auth + public.referral_partners.
 * 1. Resolves identifier (email, Partner ID, or phone) server-side if not an email.
 * 2. Authenticates using Supabase Auth BEFORE querying referral_partners.
 * 3. After successful authentication, retrieves partner record using auth_user_id = user.id.
 * 4. Validates partner status (active, suspended, pending) and temporary password lifecycle.
 * 5. Safely signs out if no linked partner profile exists.
 */
export async function partnerSignIn(
  emailOrPhoneOrId: string,
  pass: string,
): Promise<{
  success: boolean;
  partner?: PartnerUserSession;
  error?: string;
  mustChangePassword?: boolean;
  expiredTempPassword?: boolean;
}> {
  const clean = emailOrPhoneOrId.trim();
  if (!clean) {
    return {
      success: false,
      error: "Please enter your registered email, Partner ID, or phone number.",
    };
  }

  try {
    // 1. Resolve Target Login Email
    let targetEmail = clean.toLowerCase();

    if (!clean.includes("@")) {
      // Partner ID (RPxxxx) or phone number provided.
      // Resolve registered email securely via server-side Edge Function.
      try {
        const { data: lookupData, error: lookupErr } = await supabase.functions.invoke(
          "partner-lookup-email",
          {
            body: { identifier: clean },
          }
        );

        if (lookupErr) {
          let errorMsg = lookupErr.message;
          const response = (lookupErr as any).context as Response | undefined;
          if (response) {
            try {
              const bodyJson = await response.clone().json().catch(() => null);
              if (bodyJson?.error) errorMsg = bodyJson.error;
            } catch {
              // fallback to lookupErr.message
            }
          }
          return {
            success: false,
            error: errorMsg || "Unable to resolve partner account. Please sign in using your registered email.",
          };
        }

        if (!lookupData?.found || !lookupData.email) {
          return {
            success: false,
            error: lookupData?.error || "No registered partner account found with these credentials.",
          };
        }

        targetEmail = lookupData.email.toLowerCase();
      } catch (lookupException: any) {
        return {
          success: false,
          error: "Identifier lookup failed. Please sign in using your registered email address.",
        };
      }
    }

    // 2. Authenticate against Supabase Auth FIRST using the resolved email
    const { data: authData, error: authError } = await supabase.auth.signInWithPassword({
      email: targetEmail,
      password: pass,
    });

    if (authError || !authData.user) {
      return {
        success: false,
        error: authError?.message || "Incorrect password. Please try again.",
      };
    }

    // 3. User is now authenticated. Retrieve partner record using auth_user_id = authenticated user.id
    // Under RLS (portal_partner_read_own_profile), the authenticated user can query their own record.
    const { data: partnerRow, error: pErr } = await supabase
      .from("referral_partners")
      .select("*")
      .eq("auth_user_id", authData.user.id)
      .maybeSingle();

    if (pErr || !partnerRow) {
      // User authenticated in Supabase Auth, but no referral_partners record is linked to this Auth UUID.
      // Sign out immediately to prevent orphaned unauthorized access.
      await supabase.auth.signOut();
      return {
        success: false,
        error: "Authentication succeeded, but no registered partner profile is linked to this account. Please contact RSP Softwares administration.",
      };
    }

    // 4. Enforce partner account status restrictions
    if (partnerRow.status === "suspended") {
      await supabase.auth.signOut();
      return {
        success: false,
        error: `Your partner account (${partnerRow.id}) is suspended. Please contact RSP Softwares administration.`,
      };
    }

    if (partnerRow.status === "pending") {
      await supabase.auth.signOut();
      return {
        success: false,
        error: `Your partner account (${partnerRow.id}) is pending administrator verification.`,
      };
    }

    if (partnerRow.status !== "active") {
      await supabase.auth.signOut();
      return {
        success: false,
        error: `Partner account is not active (Status: ${partnerRow.status}).`,
      };
    }

    // 5. Temporary Password Expiry & Lifecycle Verification
    const metadata = authData.user.user_metadata || {};
    const mustChangePassword = Boolean(metadata.must_change_password);
    const tempExpiresAt = metadata.temp_password_expires_at;

    if (mustChangePassword && tempExpiresAt) {
      const expiresDate = new Date(tempExpiresAt);
      if (new Date() > expiresDate) {
        // Temporary password expired! Sign out immediately to prevent unauthorized access
        await supabase.auth.signOut();
        return {
          success: false,
          error: "Your temporary password has expired (valid for 24 hours). Please request an administrator password reset.",
          expiredTempPassword: true,
        };
      }
    }

    const partnerSession: PartnerUserSession = {
      ...partnerRow,
      must_change_password: mustChangePassword,
      password_setup_status: metadata.password_setup_status || (mustChangePassword ? "pending" : "completed"),
      temp_password_expires_at: tempExpiresAt,
    };

    cachePartnerSession(partnerSession);
    return {
      success: true,
      partner: partnerSession,
      mustChangePassword,
    };
  } catch (err: any) {
    console.error("[PartnerAuth] Sign-in error:", err);
    return {
      success: false,
      error: err.message || "An unexpected error occurred during partner sign-in.",
    };
  }
}

function cachePartnerSession(partner: PartnerUserSession) {
  if (typeof window === "undefined") return;
  localStorage.setItem(PARTNER_SESSION_CACHE, JSON.stringify(partner));
}

export function getPartnerSession(): PartnerUserSession | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem(PARTNER_SESSION_CACHE);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PartnerUserSession;
  } catch {
    return null;
  }
}

/**
 * Server-verified session check for Referral Partner routes (/partner).
 * Validates active Supabase session and re-verifies public.referral_partners.
 * Rejects suspended accounts immediately and enforces mandatory password change.
 */
export async function verifyPartnerSession(): Promise<PartnerUserSession | null> {
  if (typeof window === "undefined") return null;

  try {
    const { data: { session }, error: sessionErr } = await supabase.auth.getSession();
    if (sessionErr || !session?.user) {
      clearPartnerSession();
      return null;
    }

    // Enforce temporary password expiration check
    const metadata = session.user.user_metadata || {};
    const mustChangePassword = Boolean(metadata.must_change_password);
    const tempExpiresAt = metadata.temp_password_expires_at;

    if (mustChangePassword && tempExpiresAt) {
      if (new Date() > new Date(tempExpiresAt)) {
        await partnerSignOut();
        return null;
      }
    }

    // Locate partner by auth_user_id or email
    let { data: partnerRow } = await supabase
      .from("referral_partners")
      .select("*")
      .eq("auth_user_id", session.user.id)
      .maybeSingle();

    if (!partnerRow && session.user.email) {
      const { data: byEmail } = await supabase
        .from("referral_partners")
        .select("*")
        .ilike("email", session.user.email)
        .maybeSingle();

      if (byEmail) {
        await supabase
          .from("referral_partners")
          .update({ auth_user_id: session.user.id, updated_at: new Date().toISOString() })
          .eq("id", byEmail.id);
        partnerRow = { ...byEmail, auth_user_id: session.user.id };
      }
    }

    if (!partnerRow) {
      await partnerSignOut();
      return null;
    }

    // Enforce active status
    if (partnerRow.status !== "active") {
      await partnerSignOut();
      return null;
    }

    const partnerSession: PartnerUserSession = {
      ...partnerRow,
      must_change_password: mustChangePassword,
      password_setup_status: metadata.password_setup_status || (mustChangePassword ? "pending" : "completed"),
      temp_password_expires_at: tempExpiresAt,
    };

    cachePartnerSession(partnerSession);
    return partnerSession;
  } catch (err) {
    console.warn("[PartnerAuth] Verify session error:", err);
    return null;
  }
}

export async function partnerSignOut(): Promise<void> {
  try {
    await supabase.auth.signOut();
  } catch {
    // Ignore network error
  }
  clearPartnerSession();
}

function clearPartnerSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem(PARTNER_SESSION_CACHE);
}
