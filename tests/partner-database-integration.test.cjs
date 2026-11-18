const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

test("1. Partner Data Service: fetchPartnerClients correctly scopes to partner_id without synthetic tenants", () => {
  const servicePath = path.join(__dirname, "../src/lib/admin-partner-supabase.ts");
  const content = fs.readFileSync(servicePath, "utf8");

  assert.ok(content.includes("export async function fetchPartnerClients(partnerId: string)"), "Must export fetchPartnerClients");
  assert.ok(content.includes('.from("clients")'), "Must query clients table");
  assert.ok(content.includes('.eq("partner_id", partnerId)'), "Must filter by partner_id");

  // In PartnerPortalLayout, verify it calls fetchPartnerClients instead of superadmin fetchClients
  const layoutPath = path.join(__dirname, "../src/components/partner/PartnerPortalLayout.tsx");
  const layoutContent = fs.readFileSync(layoutPath, "utf8");
  assert.ok(layoutContent.includes("fetchPartnerClients(partnerId)"), "Layout must call fetchPartnerClients(partnerId)");
});

test("2. Resilient Concurrent Loading: loadPartnerData uses Promise.allSettled to protect against partial failures", () => {
  const layoutPath = path.join(__dirname, "../src/components/partner/PartnerPortalLayout.tsx");
  const layoutContent = fs.readFileSync(layoutPath, "utf8");

  assert.ok(layoutContent.includes("Promise.allSettled"), "loadPartnerData must use Promise.allSettled for fault isolation");
  assert.ok(layoutContent.includes("clientsRes.status === \"fulfilled\""), "Must handle clients result safely");
  assert.ok(layoutContent.includes("commsRes.status === \"fulfilled\""), "Must handle commissions result safely");
  assert.ok(layoutContent.includes("wdsRes.status === \"fulfilled\""), "Must handle withdrawals result safely");
  assert.ok(layoutContent.includes("bankRes.status === \"fulfilled\""), "Must handle bank details result safely");
});

test("3. Canonical Table Targeting: fetchPartnerLeads targets public.partner_shop_leads directly", () => {
  const servicePath = path.join(__dirname, "../src/lib/admin-partner-supabase.ts");
  const content = fs.readFileSync(servicePath, "utf8");

  assert.ok(content.includes('.from("partner_shop_leads")'), "Must query partner_shop_leads table");
  assert.ok(content.includes('row.shop_address || row.address'), "Must map shop_address correctly");
  assert.ok(content.includes('row.follow_up_status || "New"'), "Must map follow_up_status correctly");
});

test("4. Safe Commission & Withdrawal Queries: Supports partnerId scoping and fallback without relation join errors", () => {
  const servicePath = path.join(__dirname, "../src/lib/admin-partner-supabase.ts");
  const content = fs.readFileSync(servicePath, "utf8");

  assert.ok(content.includes("export async function fetchCommissions(partnerId?: string)"), "fetchCommissions must accept partnerId");
  assert.ok(content.includes("export async function fetchWithdrawalRequests(partnerId?: string)"), "fetchWithdrawalRequests must accept partnerId");
  assert.ok(content.includes("[CommissionService] fetchCommissions exception:"), "fetchCommissions must catch exceptions gracefully");
  assert.ok(content.includes("[Withdrawals] fetchWithdrawalRequests exception:"), "fetchWithdrawalRequests must catch exceptions gracefully");
});

test("5. Partner Balance Reconciliation: Deducts pending withdrawals and reconciles wallet balance", () => {
  const servicePath = path.join(__dirname, "../src/lib/admin-partner-supabase.ts");
  const content = fs.readFileSync(servicePath, "utf8");

  assert.ok(content.includes("reconciledWalletAvailable"), "Must compute reconciled wallet available balance");
  assert.ok(content.includes("partnerWalletBalance - pendingWithdrawals"), "Must deduct pending withdrawals from wallet balance");
});

test("6. Shops Page (/partner/shops): Displays Registration Date, Client ID, and 5-stage summary counts", () => {
  const shopsPath = path.join(__dirname, "../src/routes/partner/shops.tsx");
  const content = fs.readFileSync(shopsPath, "utf8");

  assert.ok(content.includes("Registration Date"), "Must include Registration Date column header");
  assert.ok(content.includes("toLocaleDateString"), "Must format registration date");
  assert.ok(content.includes("shop.id"), "Must display shop/client ID");
  assert.ok(content.includes("stageCounts"), "Must compute stage counts");
  assert.ok(content.includes("Stage 5: Active Customer"), "Must render Stage 5 status badge");
});

test("7. Earnings Page (/partner/earnings): Displays Shop Name, Stage 5 Bonus, and Reconciled Totals", () => {
  const earningsPath = path.join(__dirname, "../src/routes/partner/earnings.tsx");
  const content = fs.readFileSync(earningsPath, "utf8");

  assert.ok(content.includes("shopName"), "Must resolve and display shop name");
  assert.ok(content.includes("c.client_shop_name || clientShop?.shop_name || c.client_id"), "Must resolve shop name from multiple sources");
  assert.ok(content.includes("Available Balance"), "Must display Available Balance KPI");
  assert.ok(content.includes("Total Accumulated"), "Must display Total Accumulated KPI");
});

test("8. Payouts Page (/partner/payouts): Duplicate Prevention, Pending Alert Banner, and Masked Details", () => {
  const payoutsPath = path.join(__dirname, "../src/routes/partner/payouts.tsx");
  const content = fs.readFileSync(payoutsPath, "utf8");

  assert.ok(content.includes("pendingWithdrawal"), "Must check for pending withdrawal");
  assert.ok(content.includes("hasPending"), "Must track hasPending flag");
  assert.ok(content.includes("Pending Payout Request"), "Must render pending alert banner when request is active");
  assert.ok(content.includes("account_number_masked"), "Must support masked account number display");

  // In Layout, verify duplicate check prevents double submission
  const layoutPath = path.join(__dirname, "../src/components/partner/PartnerPortalLayout.tsx");
  const layoutContent = fs.readFileSync(layoutPath, "utf8");
  assert.ok(layoutContent.includes("hasPending = withdrawals.some"), "Layout must guard against duplicate submissions");
});

test("9. Bank Details & Profile (/partner/profile): Validation, Persistence, and Verification Badge", () => {
  const profilePath = path.join(__dirname, "../src/routes/partner/profile.tsx");
  const profileContent = fs.readFileSync(profilePath, "utf8");
  assert.ok(profileContent.includes("ShieldCheck"), "Profile must render verification indicator");
  assert.ok(profileContent.includes("bankDetails.is_verified"), "Must check is_verified status");

  const layoutPath = path.join(__dirname, "../src/components/partner/PartnerPortalLayout.tsx");
  const layoutContent = fs.readFileSync(layoutPath, "utf8");
  // Validation checks:
  assert.ok(layoutContent.includes("ifsc.length !== 11"), "Must validate 11-char IFSC");
  assert.ok(layoutContent.includes("acct.length < 8"), "Must validate account number length");
});

test("10. Terms Page (/partner/terms): Dynamic Pricing and Milestone Eligibility", () => {
  const termsPath = path.join(__dirname, "../src/routes/partner/terms.tsx");
  const content = fs.readFileSync(termsPath, "utf8");

  assert.ok(content.includes("bonusAmount"), "Must read dynamic bonus amount");
  assert.ok(content.includes("minWithdrawal"), "Must read dynamic min withdrawal");
  assert.ok(content.includes("isTermsAccepted"), "Must check terms acceptance");
  assert.ok(content.includes("handleAcceptTerms"), "Must bind terms acceptance action");
});

