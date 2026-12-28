import { pool } from "../config/db.js";
import { evaluateMessagingPermission } from "../utils/messagingPermissions.js";
import { getConversationUsage } from "../services/conversationLimitService.js";

export const getPlanStatus = async (req, res) => {
  try {
    // ✅ comes from token
    const userId = req.user.id;

    const result = await pool.query(
      `
      SELECT
        up.id AS user_plan_id,
        up.status,
        up.expires_at,
        p.name AS plan_name,
        p.allowed_features,
        p.messaging_permissions,
        p.conversation_limit,
        p.conversation_message_limit,
        pr.gender,
        (
          SELECT COUNT(*)::INTEGER
          FROM conversation_usage cu
          WHERE cu.user_plan_id = up.id
        ) AS conversations_used
      FROM user_plans up
      LEFT JOIN plans p ON up.plan_id = p.id
      LEFT JOIN profiles pr ON up.user_id = pr.user_id
      WHERE up.user_id = $1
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
    const expiresAt = row.expires_at ? new Date(row.expires_at) : null;
    const today = new Date();

    const daysLeft = expiresAt
      ? Math.max(Math.ceil((expiresAt - today) / (1000 * 60 * 60 * 24)), 0)
      : 0;
    const isActive =
      row.status === "active" && !!expiresAt && expiresAt > today;
    const isExpired = !!expiresAt && expiresAt <= today;
    const messagingEval = evaluateMessagingPermission(row.messaging_permissions, row.gender);

    res.json({
      active: isActive,
      expired: isExpired,
      days_left: daysLeft,
      expires_at: row.expires_at,
      plan_name: row.plan_name || "Premium Plan",
      allowed_features: row.allowed_features || null,
      messaging_permissions: messagingEval.permissions,
      messaging_allowed: isActive ? messagingEval.allowed : false,
      messaging_blocked_reason: isActive
        ? messagingEval.reason
        : "Your subscription has expired.",
      conversation_limit: row.conversation_limit,
      conversation_message_limit: row.conversation_message_limit,
      conversations_used: row.conversations_used ?? 0,
    });
  } catch (err) {
    console.error("Plan status error:", err);
    res.status(500).json({ active: false, days_left: 0, plan_name: "Free Plan" });
  }
};

export const getConversationUsageStatus = async (req, res) => {
  try {
    const participantId = Number(req.params.participantId);
    if (!Number.isInteger(participantId) || participantId <= 0) {
      return res.status(400).json({ error: "Invalid participant id" });
    }

    const usage = await getConversationUsage(req.user.id, participantId);
    if (!usage) {
      return res.status(200).json({
        active: false,
        conversation_limit: null,
        conversation_message_limit: null,
        conversations_used: 0,
        message_count: 0,
      });
    }

    return res.status(200).json({
      active: usage.active,
      expired: !usage.active,
      expires_at: usage.expires_at,
      conversation_limit: usage.conversation_limit,
      conversation_message_limit: usage.conversation_message_limit,
      conversations_used: usage.conversations_used,
      message_count: usage.message_count,
    });
  } catch (err) {
    console.error("Conversation usage status error:", err);
    return res.status(500).json({ error: "Failed to load conversation usage" });
  }
};
