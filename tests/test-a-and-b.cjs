const { PGlite } = require("@electric-sql/pglite");
const assert = require("node:assert/strict");

async function main() {
  const pg = new PGlite();

  // Create tables and functions
  await pg.exec(`
    CREATE TABLE public.shop_provisioning_locks (
      tenant_id TEXT PRIMARY KEY,
      owner_token TEXT NOT NULL,
      expires_at TIMESTAMPTZ NOT NULL,
      created_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
    );

    CREATE TABLE public.auth_rate_limits (
      key TEXT PRIMARY KEY,
      attempts INT NOT NULL DEFAULT 1,
      window_start TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp()
    );

    CREATE OR REPLACE FUNCTION public.fn_acquire_provision_lock(
      p_tenant_id TEXT, p_owner_token TEXT, p_lease_seconds INT DEFAULT 60
    ) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
    DECLARE
      v_lease_interval INTERVAL := (GREATEST(p_lease_seconds, 15) || ' seconds')::interval;
      v_row_count BIGINT := 0;
    BEGIN
      IF p_tenant_id IS NULL OR TRIM(p_tenant_id) = '' OR
         p_owner_token IS NULL OR TRIM(p_owner_token) = '' OR
         p_lease_seconds IS NULL OR p_lease_seconds <= 0 THEN
        RETURN FALSE;
      END IF;

      INSERT INTO public.shop_provisioning_locks (tenant_id, owner_token, expires_at, created_at)
      VALUES (TRIM(p_tenant_id), TRIM(p_owner_token), clock_timestamp() + v_lease_interval, clock_timestamp())
      ON CONFLICT (tenant_id) DO UPDATE
        SET owner_token = EXCLUDED.owner_token,
            expires_at  = clock_timestamp() + v_lease_interval,
            created_at  = clock_timestamp()
        WHERE shop_provisioning_locks.expires_at < clock_timestamp();

      GET DIAGNOSTICS v_row_count = ROW_COUNT;
      RETURN v_row_count > 0;
    END;
    $$;

    CREATE OR REPLACE FUNCTION public.fn_check_auth_rate_limit(
      p_key TEXT, p_max_attempts INT, p_window_seconds INT
    ) RETURNS BOOLEAN LANGUAGE plpgsql AS $$
    DECLARE
      v_window_interval INTERVAL := (p_window_seconds || ' seconds')::interval;
      v_attempts INT;
    BEGIN
      IF p_key IS NULL OR TRIM(p_key) = '' OR
         p_max_attempts IS NULL OR p_max_attempts <= 0 OR
         p_window_seconds IS NULL OR p_window_seconds <= 0 THEN
        RETURN FALSE;
      END IF;

      INSERT INTO public.auth_rate_limits (key, attempts, window_start, updated_at)
      VALUES (TRIM(p_key), 1, clock_timestamp(), clock_timestamp())
      ON CONFLICT (key) DO UPDATE
        SET attempts = CASE
              WHEN auth_rate_limits.window_start + v_window_interval < clock_timestamp()
              THEN 1
              ELSE auth_rate_limits.attempts + 1
            END,
            window_start = CASE
              WHEN auth_rate_limits.window_start + v_window_interval < clock_timestamp()
              THEN clock_timestamp()
              ELSE auth_rate_limits.window_start
            END,
            updated_at = clock_timestamp()
      RETURNING attempts INTO v_attempts;

      RETURN v_attempts <= p_max_attempts;
    END;
    $$;
  `);

  console.log("Schema and corrected functions created.\n");

  // =========================================================================
  // TEST A:
  // Hold a provisioning lock in Transaction A. Start Transaction B while the lock
  // is held. Let the lease expire while B is waiting. Commit A and verify B acquires
  // the expired lock with a full new lease duration.
  // =========================================================================
  console.log("--- RUNNING TEST A ---");
  const tenantA = "T908675";
  const tokenA = "owner-token-A";
  const tokenB = "owner-token-B";

  // Initial insert: lock held by Token A with a very short lease (100 milliseconds)
  const seedTime = Date.now();
  await pg.query(`
    INSERT INTO public.shop_provisioning_locks (tenant_id, owner_token, expires_at, created_at)
    VALUES ('${tenantA}', '${tokenA}', clock_timestamp() + interval '100 milliseconds', clock_timestamp());
  `);

  let txBResult = null;
  let txBStartTime = null;
  let txBEndTime = null;

  // Transaction A holds an exclusive row lock for 250 milliseconds
  // (the 100ms lease expires during this lock hold!)
  const promiseA = pg.transaction(async (tx) => {
    // Acquire row lock in Tx A
    await tx.query(`SELECT * FROM public.shop_provisioning_locks WHERE tenant_id = '${tenantA}' FOR UPDATE;`);
    // Hold lock while lease expires
    await new Promise((resolve) => setTimeout(resolve, 250));
    // Tx A commits at the end of this callback
  });

  // Transaction B attempts to acquire the lock while Tx A holds the row lock
  const promiseB = (async () => {
    // Small offset to ensure Tx A has already obtained the row lock
    await new Promise((resolve) => setTimeout(resolve, 30));
    txBStartTime = Date.now();
    // Transaction B executes fn_acquire_provision_lock which blocks on ON CONFLICT
    const res = await pg.query(`SELECT public.fn_acquire_provision_lock('${tenantA}', '${tokenB}', 60) AS acquired;`);
    txBEndTime = Date.now();
    txBResult = res.rows[0].acquired;
  })();

  await Promise.all([promiseA, promiseB]);

  console.log(`Tx B waited: ${txBEndTime - txBStartTime} ms`);
  console.log(`Tx B acquired result: ${txBResult}`);
  assert.strictEqual(txBResult, true, "Tx B must successfully acquire the expired lock after waiting");

  // Inspect the row state in PostgreSQL
  const lockRow = await pg.query(`
    SELECT tenant_id, owner_token, expires_at, created_at,
           EXTRACT(EPOCH FROM (expires_at - clock_timestamp())) AS remaining_seconds
    FROM public.shop_provisioning_locks
    WHERE tenant_id = '${tenantA}';
  `);
  console.log("Locked row after Tx B acquisition:", lockRow.rows[0]);

  assert.strictEqual(lockRow.rows[0].owner_token, tokenB, "Owner token must be tokenB");
  const remainingSeconds = parseFloat(lockRow.rows[0].remaining_seconds);
  console.log(`Remaining lease duration: ${remainingSeconds.toFixed(2)} seconds`);
  assert.ok(remainingSeconds > 58 && remainingSeconds <= 60, "Tx B must have full 60-second lease");
  console.log("TEST A PASSED!\n");

  // =========================================================================
  // TEST B:
  // Test fn_check_auth_rate_limit with concurrent transactions across the
  // fixed-window expiry boundary. Verify attempts, window_start, and allowed/denied results.
  // =========================================================================
  console.log("--- RUNNING TEST B ---");
  const rateLimitKey = "login:ip-concurrent-test";
  // 1-second window, max 2 attempts
  // 1. First attempt in window 1
  const a1 = await pg.query(`SELECT public.fn_check_auth_rate_limit('${rateLimitKey}', 2, 1) AS allowed;`);
  assert.strictEqual(a1.rows[0].allowed, true, "Attempt 1 should be allowed");

  // 2. Second attempt in window 1 (reaches limit)
  const a2 = await pg.query(`SELECT public.fn_check_auth_rate_limit('${rateLimitKey}', 2, 1) AS allowed;`);
  assert.strictEqual(a2.rows[0].allowed, true, "Attempt 2 should be allowed (limit reached)");

  // 3. Third attempt in window 1 (denied!)
  const a3 = await pg.query(`SELECT public.fn_check_auth_rate_limit('${rateLimitKey}', 2, 1) AS allowed;`);
  assert.strictEqual(a3.rows[0].allowed, false, "Attempt 3 should be denied (limit exceeded)");

  const stateBeforeExpiry = await pg.query(`SELECT attempts, window_start FROM public.auth_rate_limits WHERE key = '${rateLimitKey}';`);
  console.log("State before window expiry:", stateBeforeExpiry.rows[0]);
  const window1Start = new Date(stateBeforeExpiry.rows[0].window_start).getTime();

  // 4. Concurrency across expiry boundary:
  // Transaction C holds row lock while window expires.
  // Transaction D and Transaction E attempt rate limit checks concurrently.
  console.log("Executing concurrent transactions across 1-second window boundary...");

  let resC = null;
  let resD = null;

  const promiseC = pg.transaction(async (tx) => {
    // Lock the row
    await tx.query(`SELECT * FROM public.auth_rate_limits WHERE key = '${rateLimitKey}' FOR UPDATE;`);
    // Hold lock across the 1-second boundary (wait 1100 ms)
    await new Promise((resolve) => setTimeout(resolve, 1100));
    // Execute rate limit check in Tx C right before committing
    const r = await tx.query(`SELECT public.fn_check_auth_rate_limit('${rateLimitKey}', 2, 1) AS allowed;`);
    resC = r.rows[0].allowed;
  });

  const promiseD = (async () => {
    // Starts shortly after C and waits behind C's row lock
    await new Promise((resolve) => setTimeout(resolve, 50));
    const r = await pg.query(`SELECT public.fn_check_auth_rate_limit('${rateLimitKey}', 2, 1) AS allowed;`);
    resD = r.rows[0].allowed;
  })();

  await Promise.all([promiseC, promiseD]);

  console.log(`Tx C (held across expiry boundary) allowed: ${resC}`);
  console.log(`Tx D (waited behind C and ran in new window) allowed: ${resD}`);

  assert.strictEqual(resC, true, "Tx C must be allowed in reset window");
  assert.strictEqual(resD, true, "Tx D must be allowed as second attempt in reset window");

  const stateAfterExpiry = await pg.query(`
    SELECT attempts, window_start, updated_at,
           EXTRACT(EPOCH FROM (clock_timestamp() - window_start)) AS window_age_seconds
    FROM public.auth_rate_limits
    WHERE key = '${rateLimitKey}';
  `);
  console.log("State after concurrent execution in new window:", stateAfterExpiry.rows[0]);
  const window2Start = new Date(stateAfterExpiry.rows[0].window_start).getTime();

  assert.ok(window2Start > window1Start, "window_start must have advanced to new window");
  assert.strictEqual(stateAfterExpiry.rows[0].attempts, 2, "Attempts counter must be 2 in new window");

  // Attempt 3 in the new window (must now be DENIED because limit of 2 is reached)
  const a6 = await pg.query(`SELECT public.fn_check_auth_rate_limit('${rateLimitKey}', 2, 1) AS allowed;`);
  assert.strictEqual(a6.rows[0].allowed, false, "Attempt 3 in new window must be denied");
  console.log("Attempt 3 in new window correctly denied.");
  console.log("TEST B PASSED!\n");

  process.exit(0);
}

main().catch(err => {
  console.error("Test execution failed:", err);
  process.exit(1);
});

