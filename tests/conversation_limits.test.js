import dotenv from "dotenv";
dotenv.config();

import { pool } from "../config/db.js";

const assert = (condition, message) => {
  if (!condition) throw new Error(message);
};

const baseUrl = `http://127.0.0.1:${process.env.PORT || 3435}`;

const localUrl = new URL(process.env.DATABASE_URL);
assert(
  localUrl.hostname === "127.0.0.1" &&
    localUrl.port === "5433" &&
    localUrl.pathname === "/almanet_dev",
  "Refusing to run: DATABASE_URL is not the local almanet_dev database",
);

const cookieFromResponse = (response) => {
  const setCookie = response.headers.get("set-cookie");
  assert(setCookie, "Expected authentication cookie");
  return setCookie.split(";")[0];
};

const login = async (email, password) => {
  const response = await fetch(`${baseUrl}/api/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  assert(response.status === 200, `User login failed: ${response.status}`);
  return cookieFromResponse(response);
};

const adminLogin = async () => {
  const response = await fetch(`${baseUrl}/api/admin/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      email: "local.admin@example.invalid",
      password: process.env.LOCAL_ADMIN_PASSWORD,
    }),
  });
  assert(response.status === 200, `Admin login failed: ${response.status}`);
  return cookieFromResponse(response);
};

const requestJson = async (url, options = {}) => {
  const response = await fetch(url, options);
  const body = await response.json();
  return { response, body };
};

const run = async () => {
  const userPassword = process.env.LOCAL_TEST_PASSWORD;
  assert(userPassword, "LOCAL_TEST_PASSWORD is required");
  assert(process.env.LOCAL_ADMIN_PASSWORD, "LOCAL_ADMIN_PASSWORD is required");

  const adminCookie = await adminLogin();

  const unauthenticated = await fetch(`${baseUrl}/api/admin/plans`);
  assert(
    unauthenticated.status === 401,
    "Admin plan route must require authentication",
  );

  const planUpdate = await requestJson(`${baseUrl}/api/admin/plans/1`, {
    method: "PUT",
    headers: {
      "content-type": "application/json",
      cookie: adminCookie,
    },
    body: JSON.stringify({
      name: "Local Development Plan",
      description: "Local-only paid plan for development testing",
      price: 10,
      duration: 30,
      type: "paid",
      billing_info: "local",
      people_search_limit: 100,
      people_message_limit: 100,
      conversation_limit: 1,
      conversation_message_limit: 2,
      audio_call_limit: 0,
      video_call_limit: 0,
      allowed_features: {
        dashboard: true,
        profile: true,
        message: true,
        basic_search: true,
        advance_search: true,
        edit_profile: true,
        my_matches: true,
        ai_suggestion: true,
        near_me: true,
        browse_members: true,
        ai_agent: true,
      },
    }),
  });
  assert(planUpdate.response.status === 200, "Admin plan update failed");

  const userCookie = await login(
    "local.user1@example.invalid",
    userPassword,
  );

  const user1 = await pool.query(
    "SELECT id FROM users WHERE email = 'local.user1@example.invalid'",
  );
  const user1Id = user1.rows[0].id;

  const user2 = await pool.query(
    "SELECT id FROM users WHERE email = 'local.user2@example.invalid'",
  );
  const user2Id = user2.rows[0].id;

  const user3 = await pool.query(
    `
    INSERT INTO users (email, password, status)
    VALUES ('conversation.limit.test@example.invalid', 'local-test', 'Approve')
    ON CONFLICT (email) DO UPDATE SET status = EXCLUDED.status
    RETURNING id
    `,
  );
  const user3Id = user3.rows[0].id;
  await pool.query(
    `
    INSERT INTO profiles (
      user_id,
      username,
      first_name,
      last_name,
      gender
    )
    VALUES ($1, $2, 'Conversation', 'Test', 'Female')
    ON CONFLICT (user_id) DO UPDATE SET username = EXCLUDED.username
    `,
    [user3Id, `conversation_test_${user3Id}`],
  );

  const firstSend = await requestJson(`${baseUrl}/api/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: userCookie,
    },
    body: JSON.stringify({
      sender_id: user1Id,
      receiver_id: user2Id,
      content: "Conversation limit test one",
    }),
  });
  assert(firstSend.response.status === 201, "First message should be allowed");

  const secondSend = await requestJson(`${baseUrl}/api/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: userCookie,
    },
    body: JSON.stringify({
      sender_id: user1Id,
      receiver_id: user2Id,
      content: "Conversation limit test two",
    }),
  });
  assert(
    secondSend.response.status === 403 &&
      secondSend.body.code === "CONVERSATION_MESSAGE_LIMIT_REACHED",
    "Second message should hit the per-conversation limit",
  );

  const newConversation = await requestJson(`${baseUrl}/api/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: userCookie,
    },
    body: JSON.stringify({
      sender_id: user1Id,
      receiver_id: user3Id,
      content: "New conversation should be blocked",
    }),
  });
  assert(
    newConversation.response.status === 403 &&
      newConversation.body.code === "CONVERSATION_LIMIT_REACHED",
    "New conversation should hit the plan conversation limit",
  );

  await pool.query(
    `
    UPDATE user_plans
    SET status = 'expired', expires_at = NOW() - INTERVAL '1 day'
    WHERE user_id = $1 AND status = 'active'
    `,
    [user1Id],
  );
  await pool.query(
    `
    INSERT INTO user_plans (
      user_id,
      plan_id,
      status,
      starts_at,
      expires_at
    )
    SELECT $1, plan_id, 'active', NOW(), NOW() + INTERVAL '30 days'
    FROM user_plans
    WHERE user_id = $1 AND status = 'expired'
    ORDER BY id DESC
    LIMIT 1
    `,
    [user1Id],
  );

  const renewalSend = await requestJson(`${baseUrl}/api/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: userCookie,
    },
    body: JSON.stringify({
      sender_id: user1Id,
      receiver_id: user3Id,
      content: "Renewal reset test",
    }),
  });
  assert(
    renewalSend.response.status === 201,
    "Renewal should reset conversation usage",
  );

  await pool.query(
    `
    UPDATE user_plans
    SET expires_at = NOW() - INTERVAL '1 day'
    WHERE user_id = $1 AND status = 'active'
    `,
    [user1Id],
  );

  const expiredRead = await requestJson(
    `${baseUrl}/api/messages/${user2Id}?myUserId=${user1Id}`,
    { headers: { cookie: userCookie } },
  );
  assert(expiredRead.response.status === 200, "Expired users must read existing conversations");

  const expiredSend = await requestJson(`${baseUrl}/api/messages`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: userCookie,
    },
    body: JSON.stringify({
      sender_id: user1Id,
      receiver_id: user2Id,
      content: "Expired plan send",
    }),
  });
  assert(expiredSend.response.status === 403, "Expired users must not send");

  const planStatus = await requestJson(`${baseUrl}/api/me/plan-status`, {
    headers: { cookie: userCookie },
  });
  assert(
    planStatus.response.status === 200 &&
      planStatus.body.expired === true,
    "Expired plan status must be returned",
  );

  await pool.query(
    `
    DELETE FROM conversation_usage
    WHERE user_plan_id IN (
      SELECT id FROM user_plans WHERE user_id = $1
    )
    `,
    [user1Id],
  );
  await pool.query(
    `
    DELETE FROM user_plans
    WHERE user_id = $1
      AND id NOT IN (
        SELECT id FROM user_plans
        WHERE user_id = $1
        ORDER BY id ASC
        LIMIT 1
      )
    `,
    [user1Id],
  );
  await pool.query(
    `
    UPDATE user_plans
    SET status = 'active', expires_at = NOW() + INTERVAL '30 days'
    WHERE user_id = $1
    `,
    [user1Id],
  );
  await pool.query(
    `
    UPDATE plans
    SET conversation_limit = 5,
        conversation_message_limit = 50
    WHERE id = 1
    `,
  );
  await pool.query(
    `
    INSERT INTO conversation_usage (
      user_plan_id,
      participant_id,
      message_count
    )
    SELECT up.id, $1, 1
    FROM user_plans up
    WHERE up.user_id = $2
    ON CONFLICT (user_plan_id, participant_id)
    DO UPDATE SET message_count = 1
    `,
    [user2Id, user1Id],
  );
  await pool.query(
    "DELETE FROM profiles WHERE user_id = $1",
    [user3Id],
  );
  await pool.query("DELETE FROM users WHERE id = $1", [user3Id]);

  console.log("Conversation limits integration test passed");
};

run()
  .catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
