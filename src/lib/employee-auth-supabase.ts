// ── RSP MediBill: Shop Employee Authentication Service ─────────────────────
//
// Client library for managing Shop Employees via Supabase Auth Edge Functions:
//   1. shop-employee-provision (Provision, Password Reset, Active status, Role)
//   2. shop-user-login        (Unified Staff & Shop Admin login)
//
// Preserves offline billing capabilities and legacy store fallbacks.
// ─────────────────────────────────────────────────────────────────────────────

import { supabase } from "@/lib/supabase";

export interface ProvisionEmployeeParams {
  tenantId: string;
  name: string;
  email: string;
  phone: string;
  role: "Manager" | "Pharmacist" | "Cashier";
  salary?: number;
  employeeId?: string;
}

export interface ProvisionEmployeeResult {
  success: boolean;
  credentials?: {
    employee_id: string;
    name: string;
    email: string;
    phone: string;
    role: string;
    temp_password: string;
    must_change_password: boolean;
  };
  error?: string;
}

export interface ResetEmployeePasswordResult {
  success: boolean;
  credentials?: {
    employee_id: string;
    name?: string;
    phone: string;
    role?: string;
    temp_password: string;
    must_change_password: boolean;
  };
  error?: string;
}

export interface ShopUserSession {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  token_type: string;
  user: {
    id: string;
    employee_id: string;
    phone: string;
    name: string;
    tenant_id: string;
    store_name: string;
    admin_name: string;
    role: string;
    must_change_password: boolean;
  };
}

export interface ShopUserLoginResult {
  success: boolean;
  session?: ShopUserSession;
  error?: string;
}

/**
 * Obtains an active, unexpired Supabase Auth access token for the authenticated Shop Admin or Super Admin.
 * 1. Reads current browser session.
 * 2. Proactively refreshes the session if missing or expiring within 60 seconds.
 * 3. Verifies that the authenticated caller has an active session and access token.
 * 4. Strictly validates tenant boundary when expectedTenantId is provided (Super Admin exempt).
 */
export async function getShopAuthToken(
  expectedTenantId?: string
): Promise<{ token: string | null; error: string | null }> {
  try {
    const cleanExpected = expectedTenantId?.trim() || "";

    // 1. Check existing session
    const { data: sessionData, error: sessionErr } = await supabase.auth.getSession();
    if (sessionErr) {
      return {
        token: null,
        error: sessionErr.message || "Failed to retrieve Shop Admin authentication session.",
      };
    }

    let session = sessionData?.session ?? null;

    // 2. Refresh if missing or near expiry (< 60s)
    const expiresAtMs = session?.expires_at ? session.expires_at * 1000 : 0;
    const isNearExpiry = Boolean(session && expiresAtMs > 0 && expiresAtMs <= Date.now() + 60_000);

    if (!session || isNearExpiry) {
      const { data: refreshData, error: refreshErr } = await supabase.auth.refreshSession();
      if (!refreshErr && refreshData?.session) {
        session = refreshData.session;
      } else if (isNearExpiry && refreshErr) {
        return {
          token: null,
          error: "Shop Admin authentication session expired. Please sign in again.",
        };
      }
    }

    if (!session?.access_token) {
      return {
        token: null,
        error: "Authenticated session required to manage employees. Please sign in as Shop Admin.",
      };
    }

    // 3. Validate tenant boundary
    if (cleanExpected) {
      const isSuperAdmin = session.user?.app_metadata?.role === "super_admin";
      const jwtTenantId =
        typeof session.user?.app_metadata?.tenant_id === "string"
          ? session.user.app_metadata.tenant_id.trim()
          : "";

      if (!isSuperAdmin && jwtTenantId && jwtTenantId !== cleanExpected) {
        return {
          token: null,
          error: `Tenant session mismatch (session: ${jwtTenantId}, target: ${cleanExpected}). Please log in again.`,
        };
      }
    }

    return { token: session.access_token, error: null };
  } catch (err: any) {
    return {
      token: null,
      error: err?.message || "Failed to verify Shop Admin authentication session.",
    };
  }
}

/**
 * Provisions a new employee into Supabase Auth and updates public.employees / public.profiles.
 * Requires caller to be authenticated as Super Admin or active Shop Admin of that tenant.
 */
export async function sb_provisionEmployee(
  params: ProvisionEmployeeParams
): Promise<ProvisionEmployeeResult> {
  try {
    const cleanEmail = (params.email || "").trim().toLowerCase();
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!cleanEmail || !emailRegex.test(cleanEmail)) {
      return {
        success: false,
        error: "Valid employee email address is required.",
      };
    }

    const { token, error: tokenErr } = await getShopAuthToken(params.tenantId);

    if (!token) {
      return {
        success: false,
        error: tokenErr || "Authenticated session required to provision employee.",
      };
    }

    const { data, error } = await supabase.functions.invoke("shop-employee-provision", {
      body: {
        action: "create",
        tenant_id: params.tenantId,
        name: params.name,
        email: cleanEmail,
        phone: params.phone,
        role: params.role,
        salary: params.salary ?? 0,
        employee_id: params.employeeId,
      },
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (error) {
      return {
        success: false,
        error: error.message || "Failed to provision employee in Supabase Auth.",
      };
    }

    if (!data?.success) {
      return {
        success: false,
        error: data?.error || "Failed to provision employee.",
      };
    }

    return data as ProvisionEmployeeResult;
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Network error while provisioning employee.",
    };
  }
}

/**
 * Generates a new secure temporary password for an employee and sets must_change_password = true.
 */
export async function sb_resetEmployeePassword(params: {
  tenantId: string;
  employeeId?: string;
  phone?: string;
}): Promise<ResetEmployeePasswordResult> {
  try {
    const { token, error: tokenErr } = await getShopAuthToken(params.tenantId);

    if (!token) {
      return {
        success: false,
        error: tokenErr || "Authenticated session required to reset employee password.",
      };
    }

    const { data, error } = await supabase.functions.invoke("shop-employee-provision", {
      body: {
        action: "reset_password",
        tenant_id: params.tenantId,
        employee_id: params.employeeId,
        phone: params.phone,
      },
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (error) {
      return {
        success: false,
        error: error.message || "Failed to reset employee password.",
      };
    }

    if (!data?.success) {
      return {
        success: false,
        error: data?.error || "Failed to reset employee password.",
      };
    }

    return data as ResetEmployeePasswordResult;
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Network error while resetting employee password.",
    };
  }
}

/**
 * Activates or deactivates an employee account in Supabase.
 */
export async function sb_toggleEmployeeActive(params: {
  tenantId: string;
  employeeId: string;
  active: boolean;
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { token, error: tokenErr } = await getShopAuthToken(params.tenantId);

    if (!token) {
      return {
        success: false,
        error: tokenErr || "Authenticated session required to update employee status.",
      };
    }

    const { data, error } = await supabase.functions.invoke("shop-employee-provision", {
      body: {
        action: "toggle_active",
        tenant_id: params.tenantId,
        employee_id: params.employeeId,
        active: params.active,
      },
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (error) {
      return {
        success: false,
        error: error.message || "Failed to update employee status.",
      };
    }

    if (!data?.success) {
      return {
        success: false,
        error: data?.error || "Failed to update employee status.",
      };
    }

    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Network error while updating employee status.",
    };
  }
}

/**
 * Updates an employee's role in Supabase.
 */
export async function sb_updateEmployeeRole(params: {
  tenantId: string;
  employeeId: string;
  role: "Manager" | "Pharmacist" | "Cashier";
}): Promise<{ success: boolean; error?: string }> {
  try {
    const { token, error: tokenErr } = await getShopAuthToken(params.tenantId);

    if (!token) {
      return {
        success: false,
        error: tokenErr || "Authenticated session required to update employee role.",
      };
    }

    const { data, error } = await supabase.functions.invoke("shop-employee-provision", {
      body: {
        action: "update_role",
        tenant_id: params.tenantId,
        employee_id: params.employeeId,
        role: params.role,
      },
      headers: {
        Authorization: `Bearer ${token}`,
      },
    });

    if (error) {
      return {
        success: false,
        error: error.message || "Failed to update employee role.",
      };
    }

    if (!data?.success) {
      return {
        success: false,
        error: data?.error || "Failed to update employee role.",
      };
    }

    return { success: true };
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Network error while updating employee role.",
    };
  }
}

/**
 * Unified login for all shop users (Shop Admin, Manager, Pharmacist, Cashier).
 * Authenticates via shop-user-login Edge Function and registers the session in the Supabase browser client.
 */
export async function sb_shopUserLogin(
  phone: string,
  password: string,
  roleType?: "employee" | "admin"
): Promise<ShopUserLoginResult> {
  try {
    const { data, error } = await supabase.functions.invoke("shop-user-login", {
      body: { phone, password, role_type: roleType },
    });

    if (error) {
      return {
        success: false,
        error: error.message || "Invalid phone number or password.",
      };
    }

    if (!data?.success || !data?.session) {
      return {
        success: false,
        error: data?.error || "Invalid phone number or password.",
      };
    }

    if (data.session.access_token && data.session.refresh_token) {
      const { error: setSessionErr } = await supabase.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      if (setSessionErr) {
        return {
          success: false,
          error: setSessionErr.message || "Failed to establish authenticated session.",
        };
      }
    }

    return data as ShopUserLoginResult;
  } catch (err: any) {
    return {
      success: false,
      error: err.message || "Network error during shop login.",
    };
  }
}

/**
 * Dedicated Employee Login: Strictly authenticates only valid shop employees (Manager, Pharmacist, Cashier).
 * Rejects Shop Admin credentials with 401 Unauthorized.
 */
export async function sb_shopEmployeeLogin(
  phone: string,
  password: string
): Promise<ShopUserLoginResult> {
  return sb_shopUserLogin(phone, password, "employee");
}

