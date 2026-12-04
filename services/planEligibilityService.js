import { pool } from "../config/db.js";
import { eligiblePaidPlanSql } from "../utils/planEligibility.js";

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

