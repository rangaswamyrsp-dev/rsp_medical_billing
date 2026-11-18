// Supabase Edge Function: shop-employee-provision
// Purpose:
//   Secure server-side provisioning and management of Supabase Auth accounts for Shop Employees
//   (Manager, Pharmacist, Cashier).
//
// Access Control:
//   - Super Admin (verified via portal_admin_users or app_metadata.role = 'super_admin')
//   - Active Shop Admin belonging to the target tenant (verified via profiles table)
//
// Actions:
//   - "create": Provisions Auth user with deterministic email alias, sets must_change_password = true,
//               and atomically inserts profiles and employees records via fn_create_shop_employee_profile RPC.
//   - "reset_password": Generates a new secure temporary password and flags must_change_password = true.
//   - "toggle_active": Activates or deactivates an employee in profiles and employees.
//   - "update_role": Updates an employee's role across employees, profiles, and Auth metadata.

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export const EXCLUDED_TENANT_IDS = new Set(["T_PROBE_8226"]);
export const ALLOWED_ROLES = new Set(["Manager", "Pharmacist", "Cashier"]);

/**
 * Generates a cryptographically secure, high-entropy temporary password.
 * Format: Rsp#<12-random-alphanumeric-symbols>!
 */
export function generateSecureTempPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const special = "!@#$%&*";
  const all = upper + lower + digits + special;

  const randomBytes = new Uint8Array(12);
  crypto.getRandomValues(randomBytes);

  const chars: string[] = [
    upper[randomBytes[0] % upper.length],
    lower[randomBytes[1] % lower.length],
    digits[randomBytes[2] % digits.length],
    special[randomBytes[3] % special.length],
  ];

  for (let i = 4; i < 12; i++) {
    chars.push(all[randomBytes[i] % all.length]);
  }

  const shuffleBytes = new Uint8Array(chars.length);
  crypto.getRandomValues(shuffleBytes);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = shuffleBytes[i] % (i + 1);
    const temp = chars[i];
    chars[i] = chars[j];
    chars[j] = temp;
  }

  return `Rsp#${chars.join("")}!`;
}

/**
 * Deterministically constructs an internal email alias for employee Supabase Auth.
 * Format: emp.<tenant_id>.<phone>@internal.rspmedibill.com
 */
export function buildEmployeeEmail(tenantId: string, phone: string): string {
  const cleanTenant = tenantId.trim().toLowerCase();
  const cleanPhone = phone.trim().replace(/\D/g, "").slice(-10);
  return `emp.${cleanTenant}.${cleanPhone}@internal.rspmedibill.com`;
}

export function cleanPhoneNumber(rawPhone: string): string {
  let cleaned = (rawPhone || "").replace(/[^0-9]/g, "");
  if (cleaned.length === 12 && cleaned.startsWith("91")) {
    cleaned = cleaned.substring(2);
  } else if (cleaned.length === 11 && cleaned.startsWith("0")) {
    cleaned = cleaned.substring(1);
  }
  return cleaned.slice(-10);
}

interface EmployeeProvisionBody {
  action: "create" | "reset_password" | "toggle_active" | "update_role";
  tenant_id: string;
  employee_id?: string;
  name?: string;
  email?: string;
  phone?: string;
  role?: "Manager" | "Pharmacist" | "Cashier";
  salary?: number;
  active?: boolean;
}

serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      throw new Error("Server environment missing required Supabase credentials");
    }

    const supabaseAnon = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. Authenticate Caller
    const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ success: false, error: "Missing Authorization header." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return new Response(
        JSON.stringify({ success: false, error: "Bearer token missing." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: { user: callerUser }, error: callerAuthErr } = await supabaseAnon.auth.getUser(token);
    if (callerAuthErr || !callerUser) {
      return new Response(
        JSON.stringify({ success: false, error: "Invalid or expired session. Please log in again." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Parse Body
    const body: EmployeeProvisionBody = await req.json().catch(() => ({}));
    const targetTenantId = (body.tenant_id || "").trim();

    if (!targetTenantId) {
      return new Response(
        JSON.stringify({ success: false, error: "tenant_id is required." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (EXCLUDED_TENANT_IDS.has(targetTenantId) || targetTenantId.toUpperCase().startsWith("T_PROBE")) {
      return new Response(
        JSON.stringify({ success: false, error: "Prohibited tenant." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. Verify Caller Authorization: Super Admin OR Shop Admin of targetTenantId
    let isSuperAdmin = callerUser.app_metadata?.role === "super_admin";
    if (!isSuperAdmin) {
      const { data: adminRecord } = await supabaseAdmin
        .from("portal_admin_users")
        .select("user_id, is_active")
        .eq("user_id", callerUser.id)
        .eq("is_active", true)
        .maybeSingle();
      if (adminRecord) isSuperAdmin = true;
    }

    let isAuthorizedShopAdmin = false;
    if (!isSuperAdmin) {
      const { data: shopAdminProfile } = await supabaseAdmin
        .from("profiles")
        .select("id, tenant_id, role, active")
        .eq("id", callerUser.id)
        .eq("tenant_id", targetTenantId)
        .eq("role", "Admin")
        .eq("active", true)
        .maybeSingle();

      if (shopAdminProfile) {
        isAuthorizedShopAdmin = true;
      }
    }

    if (!isSuperAdmin && !isAuthorizedShopAdmin) {
      return new Response(
        JSON.stringify({ success: false, error: "Access denied. Only Super Admin or authorized Shop Admin may manage staff." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Verify tenant exists and is active
    const { data: tenant, error: tenantErr } = await supabaseAdmin
      .from("tenants")
      .select("id, name, active")
      .eq("id", targetTenantId)
      .eq("active", true)
      .maybeSingle();

    if (tenantErr || !tenant) {
      return new Response(
        JSON.stringify({ success: false, error: "Target shop is inactive or does not exist." }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const action = body.action || "create";

    // ── ACTION: CREATE EMPLOYEE ────────────────────────────────────────────────
    if (action === "create") {
      const cleanPhone = cleanPhoneNumber(body.phone || "");
      if (!cleanPhone || cleanPhone.length !== 10) {
        return new Response(
          JSON.stringify({ success: false, error: "Valid 10-digit phone number is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const cleanEmail = (body.email || "").trim().toLowerCase();
      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!cleanEmail || !emailRegex.test(cleanEmail)) {
        return new Response(
          JSON.stringify({ success: false, error: "Valid email address is required for employee account." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const role = body.role || "Cashier";
      if (!ALLOWED_ROLES.has(role)) {
        return new Response(
          JSON.stringify({ success: false, error: `Invalid role '${role}'. Allowed roles: Manager, Pharmacist, Cashier.` }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const name = (body.name || "").trim();
      if (!name) {
        return new Response(
          JSON.stringify({ success: false, error: "Employee name is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Check for phone duplicate within this tenant in profiles
      const { data: existingProfile } = await supabaseAdmin
        .from("profiles")
        .select("id, phone, tenant_id, role")
        .eq("tenant_id", targetTenantId)
        .eq("phone", cleanPhone)
        .maybeSingle();

      if (existingProfile) {
        return new Response(
          JSON.stringify({ success: false, error: `An employee with phone ${cleanPhone} already exists in this shop.` }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Check for email duplicate globally in profiles
      const { data: existingEmailProfile } = await supabaseAdmin
        .from("profiles")
        .select("id, email, phone, tenant_id")
        .eq("email", cleanEmail)
        .maybeSingle();

      if (existingEmailProfile) {
        return new Response(
          JSON.stringify({ success: false, error: `An employee with email ${cleanEmail} already exists.` }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const employeeId = (body.employee_id || "").trim() || `E${Date.now().toString().slice(-4)}`;
      const tempPassword = generateSecureTempPassword();

      let authUserId: string;
      let newlyCreatedAuth = false;

      // Check if Auth user exists with cleanEmail
      const { data: listData } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 100 });
      const existingAuth = (listData?.users || []).find((u: any) => u.email?.toLowerCase() === cleanEmail);

      if (existingAuth) {
        return new Response(
          JSON.stringify({ success: false, error: `An Auth account with email ${cleanEmail} already exists.` }),
          { status: 409, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: newAuth, error: createErr } = await supabaseAdmin.auth.admin.createUser({
        email: cleanEmail,
        password: tempPassword,
        email_confirm: true,
        user_metadata: {
          name,
          email: cleanEmail,
          phone: cleanPhone,
          role,
          tenant_id: targetTenantId,
          employee_id: employeeId,
        },
        app_metadata: {
          user_type: "shop_employee",
          tenant_id: targetTenantId,
          role,
          must_change_password: true,
          employee_id: employeeId,
        },
      });

      if (createErr || !newAuth?.user) {
        throw new Error(`Failed to create employee Auth account: ${createErr?.message}`);
      }
      authUserId = newAuth.user.id;
      newlyCreatedAuth = true;

      // Invoke atomic RPC to create profiles & employees record
      try {
        const { error: rpcErr } = await supabaseAdmin.rpc("fn_create_shop_employee_profile", {
          p_tenant_id: targetTenantId,
          p_employee_id: employeeId,
          p_user_id: authUserId,
          p_name: name,
          p_phone: cleanPhone,
          p_role: role,
          p_salary: Number(body.salary) || 0,
          p_email: cleanEmail,
        });

        if (rpcErr) {
          // Compensating rollback if auth user was newly created
          if (newlyCreatedAuth) {
            await supabaseAdmin.auth.admin.deleteUser(authUserId).catch(() => {});
          }
          throw new Error(`Profile creation failed: ${rpcErr.message}`);
        }
      } catch (rpcEx: any) {
        if (newlyCreatedAuth) {
          await supabaseAdmin.auth.admin.deleteUser(authUserId).catch(() => {});
        }
        throw rpcEx;
      }

      return new Response(
        JSON.stringify({
          success: true,
          credentials: {
            employee_id: employeeId,
            name,
            email: cleanEmail,
            phone: cleanPhone,
            role,
            temp_password: tempPassword,
            must_change_password: true,
          },
        }),
        { status: 201, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── ACTION: RESET PASSWORD ────────────────────────────────────────────────
    if (action === "reset_password") {
      const employeeId = (body.employee_id || "").trim();
      const phoneInput = cleanPhoneNumber(body.phone || "");

      let profileQuery = supabaseAdmin
        .from("profiles")
        .select("id, tenant_id, employee_id, phone, email, name, role")
        .eq("tenant_id", targetTenantId);

      if (employeeId) {
        profileQuery = profileQuery.eq("employee_id", employeeId);
      } else if (phoneInput) {
        profileQuery = profileQuery.eq("phone", phoneInput);
      } else {
        return new Response(
          JSON.stringify({ success: false, error: "Either employee_id or phone is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const { data: targetProfile, error: profErr } = await profileQuery.maybeSingle();

      if (profErr || !targetProfile) {
        return new Response(
          JSON.stringify({ success: false, error: "Employee profile not found in this shop." }),
          { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      if (targetProfile.role === "Admin") {
        return new Response(
          JSON.stringify({ success: false, error: "Cannot reset Shop Admin password through employee management." }),
          { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const tempPassword = generateSecureTempPassword();

      // Update Auth user
      const { error: authUpdateErr } = await supabaseAdmin.auth.admin.updateUserById(targetProfile.id, {
        password: tempPassword,
        app_metadata: {
          user_type: "shop_employee",
          tenant_id: targetTenantId,
          role: targetProfile.role,
          must_change_password: true,
          employee_id: targetProfile.employee_id,
        },
      });

      if (authUpdateErr) {
        return new Response(
          JSON.stringify({ success: false, error: `Auth update failed: ${authUpdateErr.message}` }),
          { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      // Update profiles flag
      await supabaseAdmin
        .from("profiles")
        .update({ must_change_password: true, updated_at: new Date().toISOString() })
        .eq("id", targetProfile.id);

      return new Response(
        JSON.stringify({
          success: true,
          credentials: {
            employee_id: targetProfile.employee_id,
            name: targetProfile.name,
            email: targetProfile.email,
            phone: targetProfile.phone,
            role: targetProfile.role,
            temp_password: tempPassword,
            must_change_password: true,
          },
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── ACTION: TOGGLE ACTIVE ──────────────────────────────────────────────────
    if (action === "toggle_active") {
      const employeeId = (body.employee_id || "").trim();
      const isActive = Boolean(body.active);

      if (!employeeId) {
        return new Response(
          JSON.stringify({ success: false, error: "employee_id is required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const now = new Date().toISOString();

      await supabaseAdmin
        .from("employees")
        .update({ active: isActive, updated_at: now })
        .eq("tenant_id", targetTenantId)
        .eq("id", employeeId);

      await supabaseAdmin
        .from("profiles")
        .update({ active: isActive, updated_at: now })
        .eq("tenant_id", targetTenantId)
        .eq("employee_id", employeeId);

      return new Response(
        JSON.stringify({ success: true, employee_id: employeeId, active: isActive }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── ACTION: UPDATE ROLE ────────────────────────────────────────────────────
    if (action === "update_role") {
      const employeeId = (body.employee_id || "").trim();
      const newRole = body.role;

      if (!employeeId || !newRole || !ALLOWED_ROLES.has(newRole)) {
        return new Response(
          JSON.stringify({ success: false, error: "Valid employee_id and allowed role required." }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }

      const now = new Date().toISOString();

      const { data: prof } = await supabaseAdmin
        .from("profiles")
        .select("id")
        .eq("tenant_id", targetTenantId)
        .eq("employee_id", employeeId)
        .maybeSingle();

      if (prof?.id) {
        await supabaseAdmin.auth.admin.updateUserById(prof.id, {
          app_metadata: { role: newRole },
          user_metadata: { role: newRole },
        });
      }

      await supabaseAdmin
        .from("employees")
        .update({ role: newRole, updated_at: now })
        .eq("tenant_id", targetTenantId)
        .eq("id", employeeId);

      await supabaseAdmin
        .from("profiles")
        .update({ role: newRole, updated_at: now })
        .eq("tenant_id", targetTenantId)
        .eq("employee_id", employeeId);

      return new Response(
        JSON.stringify({ success: true, employee_id: employeeId, role: newRole }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    return new Response(
      JSON.stringify({ success: false, error: `Unsupported action '${action}'.` }),
      { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[shop-employee-provision] Error:", err);
    return new Response(
      JSON.stringify({ success: false, error: err.message || "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

