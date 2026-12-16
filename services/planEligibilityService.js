import { pool } from "../config/db.js";
import { eligiblePaidPlanSql } from "../utils/planEligibility.js";
import { evaluateMessagingPermission } from "../utils/messagingPermissions.js";

/**
 * Returns true if `userId` currently holds an active, unexpired, paid subscription plan.
 * Fails closed (returns false) for invalid IDs.
 */
export const hasEligiblePaidPlan = async (userId, db = pool) => {
  const numericId = Number(userId);
  if (!Number.isInteger(numericId) || numericId <= 0) return false;

  const { rows } = await db.query(
    `SELECT 1 AS ok WHERE ${eligiblePaidPlanSql("$1::int")}`,
    [numericId]
  );
  return rows.length > 0;
};

/**
 * Loads the active plan's messaging limits & gender permissions for `userId`.
 */
export const getUserPlanMessagingState = async (userId, db = pool) => {
  const numericId = Number(userId);
  if (!Number.isInteger(numericId) || numericId <= 0) {
    return { hasActivePlan: false, allowed: false, reason: "No active plan found" };
  }

  const { rows } = await db.query(
    `
    SELECT
      p.people_message_limit,
      p.messaging_permissions,
      up.people_message_used,
      pr.gender AS user_gender
    FROM user_plans up
    JOIN plans p ON p.id = up.plan_id
    LEFT JOIN profiles pr ON pr.user_id = up.user_id
    WHERE up.user_id = $1
      AND up.status = 'active'
      AND up.expires_at > NOW()
    ORDER BY up.expires_at DESC
    LIMIT 1
    `,
    [numericId]
  );

  if (rows.length === 0) {
    return { hasActivePlan: false, allowed: false, reason: "No active plan found" };
  }

  const row = rows[0];
  const messagingEval = evaluateMessagingPermission(row.messaging_permissions, row.user_gender);

  return {
    hasActivePlan: true,
    people_message_limit: row.people_message_limit,
    people_message_used: row.people_message_used,
    ...messagingEval,
  };
};

