import { pool } from "../config/db.js";

export const CONVERSATION_LIMIT_REACHED_CODE = "CONVERSATION_LIMIT_REACHED";
export const CONVERSATION_MESSAGE_LIMIT_REACHED_CODE = "CONVERSATION_MESSAGE_LIMIT_REACHED";
export const CONVERSATION_LIMIT_NOT_CONFIGURED_CODE = "CONVERSATION_LIMIT_NOT_CONFIGURED";
export const NO_ACTIVE_PLAN_CODE = "NO_ACTIVE_PLAN";

export class ConversationLimitError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "ConversationLimitError";
    this.code = code;
  }
}

const limitReached = (limit, used) =>
  limit !== -1 && used >= limit;

export const executeWithConversationLimits = async (
  userId,
  participantId,
  operation,
) => {
  const client = await pool.connect();

  try {
    await client.query("BEGIN");

    const planResult = await client.query(
      `
      SELECT
        up.id AS user_plan_id,
        p.conversation_limit,
        p.conversation_message_limit
      FROM user_plans up
      JOIN plans p ON p.id = up.plan_id
      WHERE up.user_id = $1
        AND up.status = 'active'
        AND up.expires_at > NOW()
      ORDER BY up.expires_at DESC, up.id DESC
      LIMIT 1
      FOR UPDATE OF up
      `,
      [userId],
    );

    if (planResult.rows.length === 0) {
      throw new ConversationLimitError(
        NO_ACTIVE_PLAN_CODE,
        "No active plan found",
      );
    }

    const plan = planResult.rows[0];
    if (
      plan.conversation_limit === null ||
      plan.conversation_message_limit === null
    ) {
      throw new ConversationLimitError(
        CONVERSATION_LIMIT_NOT_CONFIGURED_CODE,
        "Conversation limits are not configured for this plan",
      );
    }

    const usageResult = await client.query(
      `
      SELECT message_count
      FROM conversation_usage
      WHERE user_plan_id = $1 AND participant_id = $2
      FOR UPDATE
      `,
      [plan.user_plan_id, participantId],
    );

    const existingUsage = usageResult.rows[0];
    const messageCount = existingUsage?.message_count ?? 0;

    if (
      existingUsage &&
      limitReached(plan.conversation_message_limit, messageCount)
    ) {
      throw new ConversationLimitError(
        CONVERSATION_MESSAGE_LIMIT_REACHED_CODE,
        "This conversation has reached its message limit",
      );
    }

    if (!existingUsage) {
      const conversationCountResult = await client.query(
        `
        SELECT COUNT(*)::INTEGER AS conversation_count
        FROM conversation_usage
        WHERE user_plan_id = $1
        `,
        [plan.user_plan_id],
      );
      const conversationCount =
        conversationCountResult.rows[0]?.conversation_count ?? 0;

      if (limitReached(plan.conversation_limit, conversationCount)) {
        throw new ConversationLimitError(
          CONVERSATION_LIMIT_REACHED_CODE,
          "This plan has reached its conversation limit",
        );
      }
    }

    const operationResult = await operation(client, plan);

    await client.query(
      `
      INSERT INTO conversation_usage (
        user_plan_id,
        participant_id,
        message_count
      )
      VALUES ($1, $2, 1)
      ON CONFLICT (user_plan_id, participant_id)
      DO UPDATE SET
        message_count = conversation_usage.message_count + 1,
        updated_at = NOW()
      `,
      [plan.user_plan_id, participantId],
    );

    await client.query("COMMIT");
    return operationResult;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
};

export const getConversationUsage = async (userId, participantId) => {
  const { rows } = await pool.query(
    `
    SELECT
      up.id AS user_plan_id,
      up.status,
      up.expires_at,
      p.conversation_limit,
      p.conversation_message_limit,
      COALESCE(cu.message_count, 0)::INTEGER AS message_count,
      (
        SELECT COUNT(*)::INTEGER
        FROM conversation_usage counted
        WHERE counted.user_plan_id = up.id
      ) AS conversations_used,
      (
        up.status = 'active'
        AND up.expires_at > NOW()
      ) AS active
    FROM user_plans up
    JOIN plans p ON p.id = up.plan_id
    LEFT JOIN conversation_usage cu
      ON cu.user_plan_id = up.id
      AND cu.participant_id = $2
    WHERE up.user_id = $1
    ORDER BY up.expires_at DESC, up.id DESC
    LIMIT 1
    `,
    [userId, participantId],
  );

  return rows[0] || null;
};
