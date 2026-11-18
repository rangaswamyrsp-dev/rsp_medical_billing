// Supabase Edge Function: shop-admin-change-password
// Purpose:
//   Secure server-side password update for Shop Admins on first login (or mandatory reset).
//   1. Validates caller's Bearer token via supabaseAnon.auth.getUser(token).
//   2. Verifies caller has role 'Admin' and must_change_password = true in trusted app_metadata.
//   3. Enforces strong password complexity (min 8 chars, uppercase, lowercase, number, special char).
//   4. Updates password via Supabase Admin API (service_role).
//   5. Clears must_change_password flag in app_metadata atomically upon success.
//   6. Updates public.profiles updated_at timestamp.

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

/**
 * Validates password strength:
 * - At least 8 characters
 * - At least one uppercase letter
 * - At least one lowercase letter
 * - At least one number
 * - At least one special symbol (!@#$%^&*...)
 */
export function validatePasswordStrength(pwd: string): { valid: boolean; reason?: string } {
  if (!pwd || typeof pwd !== "string") {
    return { valid: false, reason: "Password is required." };
  }
  if (pwd.length < 8) {
    return { valid: false, reason: "Password must be at least 8 characters long." };
  }
  if (!/[A-Z]/.test(pwd)) {
    return { valid: false, reason: "Password must contain at least one uppercase letter." };
  }
  if (!/[a-z]/.test(pwd)) {
    return { valid: false, reason: "Password must contain at least one lowercase letter." };
  }
  if (!/[0-9]/.test(pwd)) {
    return { valid: false, reason: "Password must contain at least one number." };
  }
  if (!/[!@#$%^&*()_+\-=\[\]{};':"\\|,.<>\/?]/.test(pwd)) {
    return { valid: false, reason: "Password must contain at least one special character." };
  }
  return { valid: true };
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
    // 1. Initialize Clients
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY") || "";
    const supabaseServiceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceKey) {
      throw new Error("Server environment missing required credentials");
    }

    const supabaseAnon = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 2. Validate Authorization Token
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

    const { data: { user: verifiedUser }, error: tokenErr } = await supabaseAnon.auth.getUser(token);
    if (tokenErr || !verifiedUser) {
      return new Response(
        JSON.stringify({ success: false, error: "Invalid or expired session. Please sign in again." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 3. Verify Server-Controlled Reset Requirement in app_metadata
    const isShopStaff =
      (verifiedUser.app_metadata?.user_type === "shop_admin" ||
       verifiedUser.app_metadata?.user_type === "shop_employee") &&
      ["Admin", "Manager", "Pharmacist", "Cashier"].includes(verifiedUser.app_metadata?.role) &&
      Boolean(verifiedUser.app_metadata?.tenant_id);
    if (!isShopStaff) {
      return new Response(
        JSON.stringify({ success: false, error: "Access denied. Only authorized shop staff may invoke this endpoint." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Check if password change is pending
    const mustChange = Boolean(verifiedUser.app_metadata?.must_change_password);
    if (!mustChange) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Password reset is not required for this account.",
        }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 4. Parse & Validate New Password
    const body = await req.json().catch(() => ({}));
    const newPassword = (body.new_password || "").toString();

    const complexity = validatePasswordStrength(newPassword);
    if (!complexity.valid) {
      return new Response(
        JSON.stringify({ success: false, error: complexity.reason }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 5. Update Password via Supabase Admin API and Clear must_change_password
    const { data: updatedAuth, error: updateErr } = await supabaseAdmin.auth.admin.updateUserById(
      verifiedUser.id,
      {
        password: newPassword,
        app_metadata: {
          ...verifiedUser.app_metadata,
          must_change_password: false,
          password_updated_at: new Date().toISOString(),
        },
      }
    );

    if (updateErr || !updatedAuth.user) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Failed to update password: ${updateErr?.message || "Unknown error"}`,
        }),
        { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 6. Sync Profile Flag & Timestamp
    await supabaseAdmin
      .from("profiles")
      .update({
        must_change_password: false,
        updated_at: new Date().toISOString(),
      })
      .eq("id", verifiedUser.id)
      .eq("tenant_id", verifiedUser.app_metadata.tenant_id);

    // 7. Return Clean Success Response
    return new Response(
      JSON.stringify({
        success: true,
        message: "Password changed successfully. Your account is now fully secured.",
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (err: any) {
    console.error("[shop-admin-change-password] Unexpected error:", err);
    return new Response(
      JSON.stringify({ success: false, error: err.message || "Internal server error" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

