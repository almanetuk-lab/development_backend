/**
 * messagingPermissions.test.js
 * Unit tests for utils/messagingPermissions.js. Pure functions — no database.
 *
 * Run: node tests/messagingPermissions.test.js
 */

import {
  DEFAULT_MESSAGING_PERMISSIONS,
  normalizeMessagingPermissions,
  getMessagingPermissionSummary,
  evaluateMessagingPermission,
} from "../utils/messagingPermissions.js";

let passed = 0;
let failed = 0;

function assertEqual(actual, expected, label) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    console.log(`  ✅ PASS  ${label}`);
    passed++;
  } else {
    console.error(`  ❌ FAIL  ${label}  [expected: ${JSON.stringify(expected)}, got: ${JSON.stringify(actual)}]`);
    failed++;
  }
}

console.log("\n📦 normalizeMessagingPermissions");
assertEqual(normalizeMessagingPermissions(undefined), DEFAULT_MESSAGING_PERMISSIONS, "undefined → both allowed");
assertEqual(normalizeMessagingPermissions(null), DEFAULT_MESSAGING_PERMISSIONS, "null → both allowed");
assertEqual(normalizeMessagingPermissions({ male: false, female: true }), { male: false, female: true }, "object female-only");
assertEqual(normalizeMessagingPermissions('{"male":true,"female":false}'), { male: true, female: false }, "JSON string male-only");
assertEqual(normalizeMessagingPermissions("both_blocked"), { male: false, female: false }, "preset string both_blocked");
assertEqual(normalizeMessagingPermissions("female_only"), { male: false, female: true }, "preset string female_only");
assertEqual(normalizeMessagingPermissions({ male: "false", female: 0 }), { male: false, female: false }, "coerces string/number falsy");
assertEqual(normalizeMessagingPermissions("{invalid-json"), DEFAULT_MESSAGING_PERMISSIONS, "invalid JSON falls back to both allowed");

console.log("\n📦 getMessagingPermissionSummary");
assertEqual(getMessagingPermissionSummary({ male: true, female: true }).key, "both_allowed", "both allowed summary");
assertEqual(getMessagingPermissionSummary({ male: true, female: false }).key, "male_only", "male only summary");
assertEqual(getMessagingPermissionSummary({ male: false, female: true }).key, "female_only", "female only summary");
assertEqual(getMessagingPermissionSummary({ male: false, female: false }).key, "both_blocked", "both blocked summary");

console.log("\n📦 evaluateMessagingPermission");
assertEqual(evaluateMessagingPermission({ male: true, female: true }, "Male").allowed, true, "both allowed → Male allowed");
assertEqual(evaluateMessagingPermission({ male: true, female: true }, "Female").allowed, true, "both allowed → Female allowed");

assertEqual(evaluateMessagingPermission({ male: true, female: false }, "Male").allowed, true, "male only → Male allowed");
assertEqual(evaluateMessagingPermission({ male: true, female: false }, "Female").allowed, false, "male only → Female blocked");
assertEqual(evaluateMessagingPermission({ male: true, female: false }, "Non-Binary").allowed, true, "male only → Non-Binary allowed");

assertEqual(evaluateMessagingPermission({ male: false, female: true }, "Male").allowed, false, "female only → Male blocked");
assertEqual(evaluateMessagingPermission({ male: false, female: true }, "Female").allowed, true, "female only → Female allowed");
assertEqual(evaluateMessagingPermission({ male: false, female: true }, "  female ").allowed, true, "casing/whitespace tolerated");

assertEqual(evaluateMessagingPermission({ male: false, female: false }, "Male").allowed, false, "both blocked → Male blocked");
assertEqual(evaluateMessagingPermission({ male: false, female: false }, "Female").allowed, false, "both blocked → Female blocked");
assertEqual(evaluateMessagingPermission({ male: false, female: false }, "Non-Binary").allowed, false, "both blocked → Non-Binary blocked");
assertEqual(evaluateMessagingPermission({ male: false, female: false }, null).allowed, false, "both blocked → unset gender blocked");

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);

