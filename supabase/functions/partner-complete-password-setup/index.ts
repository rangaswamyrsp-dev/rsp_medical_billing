// Supabase Edge Function: partner-complete-password-setup
// Purpose:
//   Finalizes partner mandatory password change.
//   1. Validates authenticated partner caller token.
//   2. Updates Supabase Auth user metadata:
//      must_change_password = false
//      password_setup_status = 'completed'
//      clears temp_password_expires_at
//   3. Updates any active portal_partner_password_resets records to 'completed'.
//   4. Logs an audit event in portal_audit_logs.

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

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
      throw new Error("Server environment missing required credentials");
    }

    const supabaseAnon = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    // 1. Authenticate Partner Caller
    const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({ error: "Missing Authorization header." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    const { data: { user: verifiedUser }, error: tokenErr } = await supabaseAnon.auth.getUser(token);

    if (tokenErr || !verifiedUser) {
      return new Response(
        JSON.stringify({ error: "Invalid or expired session. Please sign in again." }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Locate partner in referral_partners
    const { data: partnerRow, error: pErr } = await supabaseAdmin
      .from("referral_partners")
      .select("id, name, email, status")
      .eq("auth_user_id", verifiedUser.id)
      .maybeSingle();

    if (pErr || !partnerRow) {
      return new Response(
        JSON.stringify({ error: "Partner record not associated with this account." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (partnerRow.status === "suspended") {
      return new Response(
        JSON.stringify({ error: "This partner account is suspended." }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const nowIso = new Date().toISOString();

    // 3. Update Supabase Auth user metadata
    const existingMeta = verifiedUser.user_metadata || {};
    const { error: metaErr } = await supabaseAdmin.auth.admin.updateUserById(verifiedUser.id, {
      user_metadata: {
        ...existingMeta,
        must_change_password: false,
        password_setup_status: "completed",
        temp_password_expires_at: null,
        temp_password_created_at: null,
        password_updated_at: nowIso,
      },
    });

    if (metaErr) {
      throw new Error(`Failed to update password setup status: ${metaErr.message}`);
    }

    // 4. Update any approved or pending password reset requests for this partner to completed
    await supabaseAdmin
      .from("portal_partner_password_resets")
      .update({
        status: "completed",
        updated_at: nowIso,
      })
      .eq("partner_id", partnerRow.id)
      .in("status", ["pending", "approved"]);

    // 5. Audit Log
    await supabaseAdmin.from("portal_audit_logs").insert({
      id: `AUDIT-${Date.now()}`,
      actor_name: partnerRow.name,
      actor_role: "partner",
      action: "COMPLETED_MANDATORY_PASSWORD_CHANGE",
      entity_type: "partner",
      entity_id: partnerRow.id,
      new_value: {
        partner_id: partnerRow.id,
        email: partnerRow.email,
        completed_at: nowIso,
      },
      created_at: nowIso,
    });

    return new Response(
      JSON.stringify({
        success: true,
        partner_id: partnerRow.id,
        message: "Mandatory password setup completed successfully. Your account is now active.",
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: any) {
    console.error("[partner-complete-password-setup] Error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        error: error.message || "An unexpected error occurred while completing password setup.",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

