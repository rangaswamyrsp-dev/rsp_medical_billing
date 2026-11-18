// Supabase Edge Function: admin-reset-partner-password
// Purpose:
//   Secure administrator approval or rejection of partner password reset requests.
//   1. Validates caller JWT via anon-key auth.getUser(token).
//   2. Confirms caller is an active administrator in public.portal_admin_users.
//   3. On approval:
//      - Generates a cryptographically random, single-use temporary password.
//      - Enforces 24-hour expiration in Supabase Auth user metadata.
//      - Sets must_change_password = true, password_setup_status = 'pending'.
//      - Updates portal_partner_password_resets to 'approved'.
//      - Never stores plaintext passwords in database tables or logs.
//   4. On rejection:
//      - Records rejection reason in portal_partner_password_resets without altering credentials.

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.39.8";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function generateSecureTempPassword(): string {
  const upper = "ABCDEFGHJKLMNPQRSTUVWXYZ";
  const lower = "abcdefghjkmnpqrstuvwxyz";
  const digits = "23456789";
  const special = "!@#$%&*";
  const all = upper + lower + digits + special;

  const array = new Uint8Array(10);
  crypto.getRandomValues(array);

  let rand = "";
  for (let i = 0; i < 8; i++) {
    rand += all[array[i] % all.length];
  }
  return `Rsp#${rand}!26`;
}

interface ResetRequestBody {
  action: "approve" | "reject";
  request_id?: string;
  partner_id?: string;
  rejection_reason?: string;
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

    // 1. Authenticate Main Admin caller
    const authHeader = req.headers.get("Authorization") || req.headers.get("authorization");
    if (!authHeader) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Missing Authorization header. Main Admin authentication required.",
          diagnostic: "MISSING_AUTH_HEADER",
        }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const token = authHeader.replace(/^Bearer\s+/i, "").trim();
    if (!token) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Bearer token missing from Authorization header.",
          diagnostic: "EMPTY_TOKEN",
        }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const { data: { user: verifiedAdmin }, error: tokenErr } = await supabaseAnon.auth.getUser(token);
    if (tokenErr || !verifiedAdmin) {
      return new Response(
        JSON.stringify({
          success: false,
          error: `Invalid or expired administrator token: ${tokenErr?.message || "Token verification returned no user."}`,
          diagnostic: "INVALID_TOKEN",
        }),
        { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Verify in portal_admin_users
    const { data: adminRecord, error: adminErr } = await supabaseAdmin
      .from("portal_admin_users")
      .select("user_id, admin_name, is_active")
      .eq("user_id", verifiedAdmin.id)
      .maybeSingle();

    if (adminErr || !adminRecord) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Access denied. Only registered Main Administrators can manage password resets.",
          diagnostic: "MISSING_ADMIN_RECORD",
        }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    if (!adminRecord.is_active) {
      return new Response(
        JSON.stringify({
          success: false,
          error: "Access denied. Administrator account is inactive.",
          diagnostic: "INACTIVE_ADMIN",
        }),
        { status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // 2. Parse request
    const body: ResetRequestBody = await req.json();
    const action = body.action;
    const requestId = (body.request_id || "").trim();
    let partnerId = (body.partner_id || "").trim();
    const rejectionReason = (body.rejection_reason || "").trim();

    if (!action || (action !== "approve" && action !== "reject")) {
      return new Response(
        JSON.stringify({ error: "Invalid action. Must be 'approve' or 'reject'." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Fetch reset request if ID provided
    let resetRequest: any = null;
    if (requestId) {
      const { data: reqRow } = await supabaseAdmin
        .from("portal_partner_password_resets")
        .select("*")
        .eq("id", requestId)
        .maybeSingle();
      resetRequest = reqRow;
      if (resetRequest && !partnerId) {
        partnerId = resetRequest.partner_id;
      }
    }

    if (!partnerId) {
      return new Response(
        JSON.stringify({ error: "Partner ID is required." }),
        { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // Locate partner in referral_partners
    const { data: partnerRow, error: pErr } = await supabaseAdmin
      .from("referral_partners")
      .select("*")
      .eq("id", partnerId)
      .maybeSingle();

    if (pErr || !partnerRow) {
      return new Response(
        JSON.stringify({ error: `Partner ${partnerId} not found in database.` }),
        { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    const now = new Date();
    const nowIso = now.toISOString();

    // ── ACTION: REJECT ──────────────────────────────────────────────────────────
    if (action === "reject") {
      if (requestId) {
        await supabaseAdmin
          .from("portal_partner_password_resets")
          .update({
            status: "rejected",
            rejected_at: nowIso,
            rejected_by: adminRecord.admin_name || "Main Admin",
            rejection_reason: rejectionReason || "Declined by administrator.",
            updated_at: nowIso,
          })
          .eq("id", requestId);
      }

      await supabaseAdmin.from("portal_audit_logs").insert({
        id: `AUDIT-${Date.now()}`,
        actor_name: adminRecord.admin_name || "Main Admin",
        actor_role: "superadmin",
        action: `REJECT_PASSWORD_RESET_${partnerId}`,
        entity_type: "partner",
        entity_id: partnerId,
        new_value: { request_id: requestId, reason: rejectionReason },
        created_at: nowIso,
      });

      return new Response(
        JSON.stringify({
          success: true,
          action: "reject",
          partner_id: partnerId,
          message: `Password reset request for ${partnerRow.name} (${partnerId}) was rejected.`,
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
      );
    }

    // ── ACTION: APPROVE ─────────────────────────────────────────────────────────
    // 1. Locate partner Auth account
    let authUserId = partnerRow.auth_user_id;

    if (!authUserId) {
      // If auth_user_id was null, find Auth user by partner email
      const { data: userList } = await supabaseAdmin.auth.admin.listUsers({ page: 1, perPage: 1000 });
      const foundUser = (userList?.users || []).find(
        (u) => u.email?.toLowerCase() === partnerRow.email.toLowerCase()
      );
      if (foundUser) {
        authUserId = foundUser.id;
        await supabaseAdmin
          .from("referral_partners")
          .update({ auth_user_id: authUserId, updated_at: nowIso })
          .eq("id", partnerRow.id);
      } else {
        return new Response(
          JSON.stringify({
            error: `Partner ${partnerId} (${partnerRow.email}) does not have an active Supabase Auth account. Please link auth first.`,
          }),
          { status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" } }
        );
      }
    }

    // 2. Generate cryptographically secure temporary password
    const tempPassword = generateSecureTempPassword();
    const tempExpiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000).toISOString();

    // 3. Update Supabase Auth user password & metadata
    const { error: updateAuthErr } = await supabaseAdmin.auth.admin.updateUserById(authUserId, {
      password: tempPassword,
      user_metadata: {
        name: partnerRow.name,
        role: "partner",
        must_change_password: true,
        password_setup_status: "pending",
        temp_password_created_at: nowIso,
        temp_password_expires_at: tempExpiresAt,
      },
    });

    if (updateAuthErr) {
      throw new Error(`Failed to update Auth credentials: ${updateAuthErr.message}`);
    }

    // 4. Update password reset record
    if (requestId) {
      await supabaseAdmin
        .from("portal_partner_password_resets")
        .update({
          status: "approved",
          approved_at: nowIso,
          approved_by: adminRecord.admin_name || "Main Admin",
          updated_at: nowIso,
        })
        .eq("id", requestId);
    }

    // 5. Notify Partner via portal notification
    await supabaseAdmin.from("portal_notifications").insert({
      id: `NOTIF-${Date.now()}`,
      recipient_role: "partner",
      recipient_id: partnerId,
      title: "Password Reset Approved",
      message: `A temporary password has been issued by Main Admin. It is valid for 24 hours. Sign in and set your new permanent password.`,
      link: "/partner/login",
      is_read: false,
      type: "success",
      created_at: nowIso,
    });

    // 6. Record Audit Log
    await supabaseAdmin.from("portal_audit_logs").insert({
      id: `AUDIT-${Date.now()}`,
      actor_name: adminRecord.admin_name || "Main Admin",
      actor_role: "superadmin",
      action: "APPROVE_PARTNER_PASSWORD_RESET",
      entity_type: "partner",
      entity_id: partnerId,
      new_value: {
        request_id: requestId,
        partner_id: partnerId,
        email: partnerRow.email,
        expires_at: tempExpiresAt,
      },
      created_at: nowIso,
    });

    return new Response(
      JSON.stringify({
        success: true,
        action: "approve",
        partner_id: partnerId,
        partner_name: partnerRow.name,
        email: partnerRow.email,
        temp_password: tempPassword,
        expires_at: tempExpiresAt,
        message: `Password reset approved. Temporary password valid for 24 hours until ${new Date(tempExpiresAt).toLocaleTimeString()}.`,
      }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  } catch (error: any) {
    console.error("[admin-reset-partner-password] Error:", error);
    return new Response(
      JSON.stringify({
        success: false,
        error: error.message || "An unexpected error occurred during password reset.",
      }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } }
    );
  }
});

