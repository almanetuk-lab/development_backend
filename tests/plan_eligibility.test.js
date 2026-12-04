/**
 * plan_eligibility.test.js
 * ─────────────────────────────────────────────────────────────────────────────
 * Hermetic unit tests for paid-plan discovery eligibility rules:
 *   - utils/planEligibility.js (eligiblePaidPlanSql)
 *   - services/planEligibilityService.js (hasEligiblePaidPlan with mock DB)
 *   - services/searchQueryBuilder.js (buildSearchQuery injects plan filter)
 *
 * Run:  cd development_backend && node tests/plan_eligibility.test.js
 * ─────────────────────────────────────────────────────────────────────────────
 */

import { eligiblePaidPlanSql, PLAN_INELIGIBLE_CODE } from "../utils/planEligibility.js";
import { hasEligiblePaidPlan } from "../services/planEligibilityService.js";
import { buildSearchQuery } from "../services/searchQueryBuilder.js";
import { notUnavailableSql } from "../utils/banRules.js";

let passed = 0;
let failed = 0;

function assert(condition, label) {
  if (condition) {
    console.log(`  ✅ PASS  ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL  ${label}`);
    failed++;
  }
}

function assertEqual(a, b, label) {
  assert(a === b, `${label}  [expected: ${b}, got: ${a}]`);
}

function section(title) {
  console.log(`\n${"─".repeat(60)}`);
  console.log(`📦 ${title}`);
  console.log("─".repeat(60));
}

// ─── eligiblePaidPlanSql ──────────────────────────────────────────────────────
section("SQL fragment — eligiblePaidPlanSql");
const sql = eligiblePaidPlanSql("pr.user_id");
assert(sql.startsWith("EXISTS"), "uses EXISTS subquery");
assert(sql.includes("ep_up.user_id = pr.user_id"), "correlates on provided user id expression");
assert(sql.includes("ep_up.status = 'active'"), "requires active user_plans status");
assert(sql.includes("ep_up.expires_at > NOW()"), "requires unexpired expires_at");
assert(sql.includes("COALESCE(ep_p.price, 0)::numeric > 0"), "requires paid plan (price > 0)");
assertEqual(PLAN_INELIGIBLE_CODE, "USER_PLAN_INELIGIBLE", "PLAN_INELIGIBLE_CODE constant");

// ─── searchQueryBuilder integration ───────────────────────────────────────────
section("searchQueryBuilder — injects paid-plan gate across all modes");
const modes = [
  { search_mode: "basic", filters: { q: "engineer" }, coords: null },
  { search_mode: "advanced", filters: { city: "London" }, coords: null },
  { search_mode: "members", filters: {}, coords: null },
  { search_mode: "nearme", filters: { radius: 25 }, coords: { lat: 51.5, lon: -0.1 } },
];

for (const m of modes) {
  const built = buildSearchQuery({ ...m, excludeUserId: 42 });
  assert(
    built.whereSql.includes(notUnavailableSql("pr.user_id")),
    `${m.search_mode} mode includes notUnavailableSql`
  );
  assert(
    built.whereSql.includes(eligiblePaidPlanSql("pr.user_id")),
    `${m.search_mode} mode includes eligiblePaidPlanSql`
  );
}

// ─── hasEligiblePaidPlan (mock DB) ────────────────────────────────────────────
section("hasEligiblePaidPlan — input validation & DB delegation");
let queryCount = 0;
let lastQuerySql = "";
let lastQueryParams = null;

const makeMockDb = (rows) => ({
  async query(sqlText, params) {
    queryCount++;
    lastQuerySql = sqlText;
    lastQueryParams = params;
    return { rows };
  },
});

assertEqual(await hasEligiblePaidPlan(null, makeMockDb([{ ok: 1 }])), false, "null userId → false");
assertEqual(await hasEligiblePaidPlan(0, makeMockDb([{ ok: 1 }])), false, "0 userId → false");
assertEqual(await hasEligiblePaidPlan(-5, makeMockDb([{ ok: 1 }])), false, "negative userId → false");
assertEqual(await hasEligiblePaidPlan("abc", makeMockDb([{ ok: 1 }])), false, "non-numeric userId → false");
assertEqual(await hasEligiblePaidPlan(1.5, makeMockDb([{ ok: 1 }])), false, "float userId → false");
assertEqual(queryCount, 0, "invalid IDs short-circuit without DB query");

assertEqual(await hasEligiblePaidPlan("12", makeMockDb([{ ok: 1 }])), true, "numeric string with matching row → true");
assertEqual(queryCount, 1, "valid ID runs DB query");
assertEqual(lastQueryParams[0], 12, "passes coerced integer userId");
assert(lastQuerySql.includes(eligiblePaidPlanSql("$1::int")), "query delegates to eligiblePaidPlanSql");

assertEqual(await hasEligiblePaidPlan(99, makeMockDb([])), false, "no active paid plan rows → false");

// ─── Summary ──────────────────────────────────────────────────────────────────
console.log(`\n${"═".repeat(60)}`);
console.log(`Result: ${passed} passed, ${failed} failed`);
console.log("═".repeat(60));
process.exit(failed > 0 ? 1 : 0);

