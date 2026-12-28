/**
 * plan_messaging_permissions.test.js
 * Integration tests for plan-level gender messaging permissions:
 *  - Admin create & update plan with messaging_permissions
 *  - GET /api/me/plan-status reflects messaging_allowed + messaging_permissions
 *  - POST /api/messages enforces Male/Female/Both allowed/blocked rules
 *
 * Requires dev server running on PORT (default 3435).
 * Run: node tests/plan_messaging_permissions.test.js
 */

import dotenv from "dotenv";
dotenv.config();

import supertest from "supertest";
import jwt from "jsonwebtoken";
import { pool } from "../config/db.js";
import { BASE_URL } from "./helpers/testApp.js";

const server = supertest(BASE_URL);

let passed = 0;
let failed = 0;

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function it(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ✅ PASS  ${name}`);
  } catch (err) {
    failed++;
    console.error(`  ❌ FAIL  ${name}: ${err.message}`);
  }
}

function mintUserToken(user) {
  return jwt.sign(
    { id: user.id, email: user.email, status: "Approve" },
    process.env.ACCESS_SECRET_KEY,
    { expiresIn: "30m" }
  );
}

function mintAdminToken() {
  return jwt.sign(
    { id: 1, email: "almanetuk@gmail.com", role: "admin" },
    process.env.ACCESS_SECRET_KEY,
    { expiresIn: "30m" }
  );
}

const createdPlanIds = [];
const createdUserIds = [];

async function createTestUser(gender, suffix) {
  const email = `qa_msg_perm_${suffix}_${Date.now()}@test.local`;
  const userRes = await pool.query(
    `INSERT INTO users (email, password, status, is_email_verified)
     VALUES ($1, 'hashed_pw', 'Approve', true)
     RETURNING id, email`,
    [email]
  );
  const user = userRes.rows[0];
  createdUserIds.push(user.id);

  await pool.query(
    `INSERT INTO profiles (user_id, username, first_name, last_name, gender)
     VALUES ($1, $2, $3, 'Tester', $4)`,
    [user.id, `qa_${suffix}_${user.id}`, `QA_${suffix}`, gender]
  );
  return user;
}

async function assignPlanToUser(userId, planId) {
  await pool.query(`DELETE FROM user_plans WHERE user_id = $1`, [userId]);
  await pool.query(
    `INSERT INTO user_plans (user_id, plan_id, status, starts_at, expires_at, people_message_used)
     VALUES ($1, $2, 'active', NOW(), NOW() + INTERVAL '30 days', 0)`,
    [userId, planId]
  );
}

async function run() {
  console.log("\n📦 Plan Messaging Permissions Integration Tests");

  const adminToken = mintAdminToken();
  let planId = null;
  let maleUser = null;
  let femaleUser = null;
  let recipientUser = null;

  try {
    maleUser = await createTestUser("Male", "male");
    femaleUser = await createTestUser("Female", "female");
    recipientUser = await createTestUser("Female", "recipient");

    const maleToken = mintUserToken(maleUser);
    const femaleToken = mintUserToken(femaleUser);

    await it("Admin creates plan blocking Male messaging (Female only)", async () => {
      const res = await server
        .post("/api/admin/plans")
        .set("Cookie", `adminAccessToken=${adminToken}`)
        .send({
          name: "QA Female Messaging Only Plan",
          description: "Test plan",
          price: 19.99,
          duration: 30,
          type: "Basic",
          billing_info: "Monthly",
          people_message_limit: 50,
          allowed_features: { dashboard: true, message: true },
          messaging_permissions: { male: false, female: true },
        });

      assert(res.status === 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
      planId = res.body.id;
      createdPlanIds.push(planId);
      assert(res.body.messaging_permissions?.male === false, "Expected male=false");
      assert(res.body.messaging_permissions?.female === true, "Expected female=true");
    });

    await assignPlanToUser(maleUser.id, planId);
    await assignPlanToUser(femaleUser.id, planId);

    await it("Plan status reflects blocked messaging for Male and allowed for Female", async () => {
      const maleStatus = await server
        .get("/api/me/plan-status")
        .set("Cookie", `accessToken=${maleToken}`);
      assert(maleStatus.status === 200, `Expected 200, got ${maleStatus.status}`);
      assert(maleStatus.body.messaging_allowed === false, "Expected Male messaging_allowed=false");

      const femaleStatus = await server
        .get("/api/me/plan-status")
        .set("Cookie", `accessToken=${femaleToken}`);
      assert(femaleStatus.status === 200, `Expected 200, got ${femaleStatus.status}`);
      assert(femaleStatus.body.messaging_allowed === true, "Expected Female messaging_allowed=true");
    });

    await it("Male user is blocked from sending message (403 MESSAGING_GENDER_BLOCKED)", async () => {
      const res = await server
        .post("/api/messages")
        .set("Cookie", `accessToken=${maleToken}`)
        .send({
          sender_id: maleUser.id,
          receiver_id: recipientUser.id,
          content: "Hello from male user",
        });

      assert(res.status === 403, `Expected 403, got ${res.status}: ${JSON.stringify(res.body)}`);
      assert(
        res.body.code === "MESSAGING_GENDER_BLOCKED",
        `Expected MESSAGING_GENDER_BLOCKED, got ${JSON.stringify(res.body)}`
      );
    });

    await it("Female user is allowed to send message (201)", async () => {
      const res = await server
        .post("/api/messages")
        .set("Cookie", `accessToken=${femaleToken}`)
        .send({
          sender_id: femaleUser.id,
          receiver_id: recipientUser.id,
          content: "Hello from female user",
        });

      assert(res.status === 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.body)}`);
    });

    await it("Admin updates plan to block both Male and Female messaging", async () => {
      const res = await server
        .put(`/api/admin/plans/${planId}`)
        .set("Cookie", `adminAccessToken=${adminToken}`)
        .send({
          name: "QA Female Messaging Only Plan",
          description: "Test plan updated",
          price: 19.99,
          duration: 30,
          type: "Basic",
          billing_info: "Monthly",
          people_message_limit: 50,
          audio_call_limit: 0,
          video_call_limit: 0,
          people_search_limit: 0,
          allowed_features: { dashboard: true, message: true },
          messaging_permissions: { male: false, female: false },
        });

      assert(res.status === 200, `Expected 200, got ${res.status}: ${JSON.stringify(res.body)}`);
      assert(res.body.plan?.messaging_permissions?.male === false, "Expected male=false after update");
      assert(res.body.plan?.messaging_permissions?.female === false, "Expected female=false after update");
    });

    await it("Female user is now also blocked when both genders are blocked", async () => {
      const res = await server
        .post("/api/messages")
        .set("Cookie", `accessToken=${femaleToken}`)
        .send({
          sender_id: femaleUser.id,
          receiver_id: recipientUser.id,
          content: "Hello after both blocked",
        });

      assert(res.status === 403, `Expected 403, got ${res.status}: ${JSON.stringify(res.body)}`);
      assert(
        res.body.code === "MESSAGING_GENDER_BLOCKED",
        `Expected MESSAGING_GENDER_BLOCKED, got ${JSON.stringify(res.body)}`
      );
    });

    await it("Admin updates plan to allow Male only, Male user can now send message", async () => {
      const updateRes = await server
        .put(`/api/admin/plans/${planId}`)
        .set("Cookie", `adminAccessToken=${adminToken}`)
        .send({
          name: "QA Male Messaging Only Plan",
          description: "Test plan male only",
          price: 19.99,
          duration: 30,
          type: "Basic",
          billing_info: "Monthly",
          people_message_limit: 50,
          audio_call_limit: 0,
          video_call_limit: 0,
          people_search_limit: 0,
          allowed_features: { dashboard: true, message: true },
          messaging_permissions: { male: true, female: false },
        });
      assert(updateRes.status === 200, `Expected 200, got ${updateRes.status}`);

      const sendRes = await server
        .post("/api/messages")
        .set("Cookie", `accessToken=${maleToken}`)
        .send({
          sender_id: maleUser.id,
          receiver_id: recipientUser.id,
          content: "Hello from allowed male user",
        });
      assert(sendRes.status === 201, `Expected 201, got ${sendRes.status}: ${JSON.stringify(sendRes.body)}`);
    });
  } finally {
    // Clean up all test rows
    if (createdUserIds.length > 0) {
      await pool.query(`DELETE FROM notifications WHERE user_id = ANY($1::int[]) OR sender_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM messages WHERE sender_id = ANY($1::int[]) OR receiver_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM user_plans WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM profiles WHERE user_id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
      await pool.query(`DELETE FROM users WHERE id = ANY($1::int[])`, [createdUserIds]).catch(() => {});
    }
    if (createdPlanIds.length > 0) {
      await pool.query(`DELETE FROM plans WHERE id = ANY($1::int[])`, [createdPlanIds]).catch(() => {});
    }
    await pool.end();
  }

  console.log(`\n${passed} passed, ${failed} failed`);
  process.exit(failed > 0 ? 1 : 0);
}

run();
