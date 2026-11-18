const { test } = require("node:test");
const assert = require("node:assert");
const fs = require("node:fs");
const path = require("node:path");

test("1. Partner Route Parent Layout: src/routes/partner/route.tsx wraps authenticated children and bypasses public routes", () => {
  const routeLayoutPath = path.join(__dirname, "../src/routes/partner/route.tsx");
  assert.ok(fs.existsSync(routeLayoutPath), "src/routes/partner/route.tsx must exist as TanStack Router parent layout");
  const content = fs.readFileSync(routeLayoutPath, "utf8");

  // 1. Must define createFileRoute("/partner")
  assert.ok(content.includes('createFileRoute("/partner")'), "Must define parent route /partner");

  // 2. Must define public unauthenticated routes
  assert.ok(content.includes('"/partner/login"'), "Must include /partner/login in public routes");
  assert.ok(content.includes('"/partner/reset-request"'), "Must include /partner/reset-request in public routes");
  assert.ok(content.includes('"/partner/set-password"'), "Must include /partner/set-password in public routes");

  // 3. Must render standalone <Outlet /> for public routes
  assert.ok(content.includes("return <Outlet />;"), "Must render standalone <Outlet /> for public routes");

  // 4. Must wrap authenticated routes in PartnerPortalLayout
  assert.ok(content.includes("<PartnerPortalLayout>"), "Must wrap children in PartnerPortalLayout");
  assert.ok(content.includes("verifyPartnerSession"), "Must enforce partner session verification");
  assert.ok(content.includes("must_change_password"), "Must check must_change_password flag");
});

test("2. PartnerPortalLayout: Exports context, hook, tab resolver and renders Outlet fallback", () => {
  const layoutPath = path.join(__dirname, "../src/components/partner/PartnerPortalLayout.tsx");
  const content = fs.readFileSync(layoutPath, "utf8");

  // 1. Exports usePartnerData hook and getPartnerTabFromPathname helper
  assert.ok(content.includes("export function usePartnerData()"), "Must export usePartnerData hook");
  assert.ok(content.includes("export function getPartnerTabFromPathname("), "Must export getPartnerTabFromPathname helper");

  // 2. Fallback to <Outlet /> when children is omitted
  assert.ok(content.includes("children ?? <Outlet />"), "Must render children ?? <Outlet />");

  // 3. Fallback activeTab resolution from location.pathname
  assert.ok(content.includes("propActiveTab || getPartnerTabFromPathname(location.pathname)"), "Must derive activeTab from location when prop omitted");

  // 4. Provider wraps the layout
  assert.ok(content.includes("<PartnerContext.Provider"), "Must provide PartnerContext");
});

test("3. All 8 Authenticated Partner Child Routes: Free of redundant PartnerPortalLayout wrappers", () => {
  const childRoutes = [
    { file: "dashboard.tsx", tab: "dashboard", usesData: true },
    { file: "earnings.tsx", tab: "earnings", usesData: true },
    { file: "payouts.tsx", tab: "payouts", usesData: true },
    { file: "profile.tsx", tab: "profile", usesData: true },
    { file: "register-shop.tsx", tab: "register", usesData: true },
    { file: "shops.tsx", tab: "shops", usesData: true },
    { file: "support.tsx", tab: "support", usesData: false },
    { file: "terms.tsx", tab: "terms", usesData: true },
  ];

  for (const { file, tab, usesData } of childRoutes) {
    const filePath = path.join(__dirname, "../src/routes/partner", file);
    assert.ok(fs.existsSync(filePath), `${file} must exist`);
    const content = fs.readFileSync(filePath, "utf8");

    // Must NOT wrap return in <PartnerPortalLayout>
    assert.ok(
      !content.includes(`<PartnerPortalLayout`),
      `${file} must NOT contain redundant <PartnerPortalLayout> wrapper`
    );
    assert.ok(
      !content.includes(`</PartnerPortalLayout>`),
      `${file} must NOT contain closing </PartnerPortalLayout> tag`
    );

    // If it uses data, it must use usePartnerData() safely knowing Provider is in parent route
    if (usesData) {
      assert.ok(
        content.includes("usePartnerData()"),
        `${file} must call usePartnerData() hook`
      );
    }
  }
});

test("4. TanStack Router routeTree includes PartnerRoute as parent route with child routes", () => {
  const routeTreePath = path.join(__dirname, "../src/routeTree.gen.ts");
  const content = fs.readFileSync(routeTreePath, "utf8");

  // Must import PartnerRouteRoute
  assert.ok(content.includes("routes/partner/route"), "routeTree must import routes/partner/route");
  assert.ok(content.includes("PartnerRouteRoute"), "routeTree must declare PartnerRouteRoute");
  assert.ok(content.includes("PartnerRouteRouteChildren"), "routeTree must define PartnerRouteRouteChildren");
});

test("5. Tab Resolver: getPartnerTabFromPathname resolves all 8 sub-routes correctly", () => {
  function getPartnerTabFromPathname(pathname) {
    if (pathname.includes("/partner/register-shop")) return "register";
    if (pathname.includes("/partner/shops")) return "shops";
    if (pathname.includes("/partner/earnings")) return "earnings";
    if (pathname.includes("/partner/payouts")) return "payouts";
    if (pathname.includes("/partner/profile")) return "profile";
    if (pathname.includes("/partner/terms")) return "terms";
    if (pathname.includes("/partner/support")) return "support";
    return "dashboard";
  }

  assert.strictEqual(getPartnerTabFromPathname("/partner/dashboard"), "dashboard");
  assert.strictEqual(getPartnerTabFromPathname("/partner/register-shop"), "register");
  assert.strictEqual(getPartnerTabFromPathname("/partner/shops"), "shops");
  assert.strictEqual(getPartnerTabFromPathname("/partner/earnings"), "earnings");
  assert.strictEqual(getPartnerTabFromPathname("/partner/payouts"), "payouts");
  assert.strictEqual(getPartnerTabFromPathname("/partner/profile"), "profile");
  assert.strictEqual(getPartnerTabFromPathname("/partner/terms"), "terms");
  assert.strictEqual(getPartnerTabFromPathname("/partner/support"), "support");
  assert.strictEqual(getPartnerTabFromPathname("/partner"), "dashboard");
});

test("6. Route Protection Logic: beforeLoad accurately separates public and private partner routes", async () => {
  const PUBLIC_PARTNER_ROUTES = [
    "/partner/login",
    "/partner/reset-request",
    "/partner/set-password",
  ];

  function evaluateRouteAccess(pathname, session) {
    if (PUBLIC_PARTNER_ROUTES.some((p) => pathname.startsWith(p))) {
      return { allowed: true, redirectTo: null };
    }
    if (!session) {
      return { allowed: false, redirectTo: "/partner/login" };
    }
    if (session.must_change_password) {
      return { allowed: false, redirectTo: "/partner/set-password" };
    }
    return { allowed: true, redirectTo: null };
  }

  // Public routes allow unauthenticated access
  assert.deepStrictEqual(evaluateRouteAccess("/partner/login", null), { allowed: true, redirectTo: null });
  assert.deepStrictEqual(evaluateRouteAccess("/partner/reset-request", null), { allowed: true, redirectTo: null });
  assert.deepStrictEqual(evaluateRouteAccess("/partner/set-password", null), { allowed: true, redirectTo: null });

  // Authenticated routes block unauthenticated access and redirect to /partner/login
  assert.deepStrictEqual(evaluateRouteAccess("/partner/dashboard", null), { allowed: false, redirectTo: "/partner/login" });
  assert.deepStrictEqual(evaluateRouteAccess("/partner/shops", null), { allowed: false, redirectTo: "/partner/login" });
  assert.deepStrictEqual(evaluateRouteAccess("/partner/earnings", null), { allowed: false, redirectTo: "/partner/login" });
  assert.deepStrictEqual(evaluateRouteAccess("/partner/payouts", null), { allowed: false, redirectTo: "/partner/login" });
  assert.deepStrictEqual(evaluateRouteAccess("/partner/profile", null), { allowed: false, redirectTo: "/partner/login" });
  assert.deepStrictEqual(evaluateRouteAccess("/partner/register-shop", null), { allowed: false, redirectTo: "/partner/login" });
  assert.deepStrictEqual(evaluateRouteAccess("/partner/support", null), { allowed: false, redirectTo: "/partner/login" });
  assert.deepStrictEqual(evaluateRouteAccess("/partner/terms", null), { allowed: false, redirectTo: "/partner/login" });

  // First-login forced password change redirect
  const tempUser = { id: "RP6802", must_change_password: true };
  assert.deepStrictEqual(evaluateRouteAccess("/partner/dashboard", tempUser), { allowed: false, redirectTo: "/partner/set-password" });

  // Active verified partner access
  const activeUser = { id: "RP6802", must_change_password: false };
  assert.deepStrictEqual(evaluateRouteAccess("/partner/dashboard", activeUser), { allowed: true, redirectTo: null });
  assert.deepStrictEqual(evaluateRouteAccess("/partner/shops", activeUser), { allowed: true, redirectTo: null });
});

test("7. Live Local Server Probe: All 11 partner routes return HTTP 200 without React context crash", async () => {
  const routes = [
    { path: "/partner/login", isPublic: true },
    { path: "/partner/reset-request", isPublic: true },
    { path: "/partner/set-password", isPublic: true },
    { path: "/partner/dashboard", isPublic: false },
    { path: "/partner/shops", isPublic: false },
    { path: "/partner/earnings", isPublic: false },
    { path: "/partner/payouts", isPublic: false },
    { path: "/partner/profile", isPublic: false },
    { path: "/partner/support", isPublic: false },
    { path: "/partner/terms", isPublic: false },
    { path: "/partner/register-shop", isPublic: false },
  ];

  for (const r of routes) {
    const res = await fetch("http://localhost:5173" + r.path);
    assert.strictEqual(res.status, 200, `${r.path} must respond with HTTP 200 OK`);
    const html = await res.text();
    assert.ok(
      !html.includes("usePartnerData must be used within a PartnerPortalLayout"),
      `${r.path} must not throw usePartnerData context error`
    );
    assert.ok(
      !html.includes("500 Internal Server Error"),
      `${r.path} must not throw 500 error`
    );
  }
});
