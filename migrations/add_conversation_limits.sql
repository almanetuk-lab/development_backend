ALTER TABLE plans
  ADD COLUMN IF NOT EXISTS conversation_limit INTEGER NOT NULL DEFAULT 5,
  ADD COLUMN IF NOT EXISTS conversation_message_limit INTEGER NOT NULL DEFAULT 50;

CREATE TABLE IF NOT EXISTS conversation_usage (
  id SERIAL PRIMARY KEY,
  user_plan_id INTEGER NOT NULL REFERENCES user_plans(id) ON DELETE CASCADE,
  participant_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  message_count INTEGER NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_plan_id, participant_id)
);

CREATE INDEX IF NOT EXISTS idx_conversation_usage_user_plan
  ON conversation_usage (user_plan_id);

INSERT INTO conversation_usage (user_plan_id, participant_id, message_count)
SELECT
  up.id,
  CASE
    WHEN m.sender_id = up.user_id THEN m.receiver_id
    ELSE m.sender_id
  END AS participant_id,
  COUNT(*)::INTEGER AS message_count
FROM user_plans up
JOIN messages m
  ON m.sender_id = up.user_id
  OR m.receiver_id = up.user_id
WHERE
  (up.starts_at IS NULL OR m.created_at >= up.starts_at)
  AND (up.expires_at IS NULL OR m.created_at <= up.expires_at)
GROUP BY up.id, participant_id
ON CONFLICT (user_plan_id, participant_id)
DO UPDATE SET
  message_count = EXCLUDED.message_count,
  updated_at = NOW();
