import { pool } from "../config/db.js";
import { evaluateMessagingPermission } from "../utils/messagingPermissions.js";

export const getPlanStatus = async (req, res) => {
  try {
    // ✅ comes from token
    const userId = req.user.id;

    const result = await pool.query(
      `
      SELECT up.expires_at, p.name as plan_name, p.allowed_features, p.messaging_permissions, pr.gender
      FROM user_plans up
      LEFT JOIN plans p ON up.plan_id = p.id
      LEFT JOIN profiles pr ON up.user_id = pr.user_id
      WHERE up.user_id = $1
        AND up.status = 'active'
      ORDER BY up.expires_at DESC
      LIMIT 1
      `,
      [userId]
    );

    if (result.rows.length === 0) {
      return res.json({
        active: false,
        days_left: 0,
        plan_name: "Free Plan",
        allowed_features: null,
        messaging_permissions: null,
        messaging_allowed: false,
        messaging_blocked_reason: null,
      });
    }

    const row = result.rows[0];
    const expiresAt = new Date(row.expires_at);
    const today = new Date();

    const daysLeft = Math.max(
      Math.ceil((expiresAt - today) / (1000 * 60 * 60 * 24)),
      0
    );
    const isActive = daysLeft > 0;
    const messagingEval = evaluateMessagingPermission(row.messaging_permissions, row.gender);

    res.json({
      active: isActive,
      days_left: daysLeft,
      plan_name: row.plan_name || "Premium Plan",
      allowed_features: row.allowed_features || null,
      messaging_permissions: messagingEval.permissions,
      messaging_allowed: isActive ? messagingEval.allowed : false,
      messaging_blocked_reason: isActive ? messagingEval.reason : null,
    });
  } catch (err) {
    console.error("Plan status error:", err);
    res.status(500).json({ active: false, days_left: 0, plan_name: "Free Plan" });
  }
};
