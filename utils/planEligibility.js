// Pure subscription-plan visibility rules shared by SQL queries and services.
// No imports on purpose: safe to use from hermetic unit tests and low-level modules.
//
// A user is eligible to appear to other users when they have at least one active,
// unexpired, paid subscription plan:
//   user_plans.status = 'active'
//   AND user_plans.expires_at > NOW()
//   AND COALESCE(plans.price, 0)::numeric > 0

export const PLAN_INELIGIBLE_CODE = "USER_PLAN_INELIGIBLE";

/**
 * SQL condition that is TRUE when the user id expression belongs to a user
 * with an active, unexpired, paid subscription plan.
 */
export const eligiblePaidPlanSql = (userIdExpr) =>
  `EXISTS (SELECT 1 FROM user_plans ep_up JOIN plans ep_p ON ep_p.id = ep_up.plan_id WHERE ep_up.user_id = ${userIdExpr} AND ep_up.status = 'active' AND ep_up.expires_at > NOW() AND COALESCE(ep_p.price, 0)::numeric > 0)`;

