/**
 * myMatchesScoring.test.js
 * Tests for dynamic My Matches scoring, threshold filtering, priority multipliers,
 * tie-breaker ranking, validation, and config caching.
 *
 * Run:  node tests/myMatchesScoring.test.js
 */

import {
  DEFAULT_MY_MATCHES_CONFIG,
  getMaxPossibleScore,
  getMyMatchesConfig,
  invalidateMyMatchesConfigCache,
  normalizeMyMatchesConfig,
  rankAndFilterMatches,
  scoreCandidate,
  validateMyMatchesConfig,
} from "../services/myMatchesScoringService.js";
import { getUserMatches } from "../controller/userMatchesController.js";
import { pool } from "../config/db.js";

let passed = 0;
let failed = 0;

function assertEqual(actual, expected, label) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (ok) {
    console.log(`  ✅ PASS  ${label}`);
    passed++;
  } else {
    console.error(
      `  ❌ FAIL  ${label}  [expected: ${JSON.stringify(expected)}, got: ${JSON.stringify(actual)}]`
    );
    failed++;
  }
}

function assertTrue(cond, label) {
  assertEqual(Boolean(cond), true, label);
}

/* ── 1. Normalization & Defaults ──────────────────────────────────────────── */
console.log("\n📦 normalizeMyMatchesConfig & getMaxPossibleScore");

const defNorm = normalizeMyMatchesConfig(null);
assertEqual(defNorm, DEFAULT_MY_MATCHES_CONFIG, "null config returns exact defaults");
assertEqual(getMaxPossibleScore(defNorm), 52, "baseline max possible score is 52");

const clamped = normalizeMyMatchesConfig({
  min_score_threshold: 150,
  top_n: 0,
  missing_photo_penalty: -5,
  categories: {
    location: { weight: 10, priority: "invalid" },
  },
  priority_order: ["location", "location", "unknown"],
});
assertEqual(clamped.min_score_threshold, 100, "threshold clamped to 100");
assertEqual(clamped.top_n, 1, "top_n clamped to 1");
assertEqual(clamped.missing_photo_penalty, 0, "penalty clamped to 0");
assertEqual(clamped.categories.location, { weight: 5, priority: "medium" }, "weight clamped to 5, bad priority defaults");
assertEqual(clamped.priority_order.length, 5, "priority_order deduplicated and completed to 5 categories");
assertEqual(clamped.priority_order[0], "location", "valid leading priority preserved");

/* ── 2. Validation ────────────────────────────────────────────────────────── */
console.log("\n📦 validateMyMatchesConfig");

assertEqual(validateMyMatchesConfig(null).ok, false, "null payload rejected");
assertEqual(validateMyMatchesConfig({ min_score_threshold: 101 }).ok, false, "threshold > 100 rejected");
assertEqual(validateMyMatchesConfig({ top_n: 101 }).ok, false, "top_n > 100 rejected");
assertEqual(validateMyMatchesConfig({ categories: { bogus: { weight: 1 } } }).ok, false, "unknown category rejected");
assertEqual(
  validateMyMatchesConfig({
    categories: {
      location: { weight: 0, priority: "medium" },
      career_education: { weight: 0, priority: "medium" },
      interests_hobbies: { weight: 0, priority: "medium" },
      relationship_goals: { weight: 0, priority: "medium" },
      lifestyle_personality: { weight: 0, priority: "medium" },
    },
  }).ok,
  false,
  "all-zero category weights rejected"
);
assertEqual(validateMyMatchesConfig({ min_score_threshold: 45, top_n: 10 }).ok, true, "valid partial payload accepted");

/* ── 3. Dynamic Scoring & Missing Photo Penalty ───────────────────────────── */
console.log("\n📦 scoreCandidate");

const baseUser = {
  user_id: 1,
  country: "India",
  state: "Delhi",
  city: "New Delhi",
  profession: "Engineer",
  education: "B.Tech",
  company: "Acme",
  skills: ["Node.js"],
  interests: ["Music"],
  hobbies: ["Reading"],
  languages_spoken: ["English"],
  love_language_affection: ["Quality Time"],
  relationship_goal: "Marriage",
  relationship_values: "Honesty",
  age: 28,
  height: 175,
  image_url: "https://example.com/a.jpg",
};

const candidatePerfectLoc = {
  user_id: 2,
  country: "India",
  state: "Delhi",
  city: "New Delhi", // +6 location
  image_url: "https://example.com/b.jpg",
};

const defaultScored = scoreCandidate(baseUser, candidatePerfectLoc, DEFAULT_MY_MATCHES_CONFIG);
assertEqual(defaultScored.match_score, 6, "default weights: location match = 6 pts");
assertEqual(defaultScored.match_percentage, Math.round((6 / 52) * 100), "default percentage = round(6/52 * 100) = 12%");

const highLocationConfig = normalizeMyMatchesConfig({
  categories: {
    ...DEFAULT_MY_MATCHES_CONFIG.categories,
    location: { weight: 2, priority: "high" }, // 2 * 1.5 = 3x => location max 18, total max 64
  },
});
const boostedLocScored = scoreCandidate(baseUser, candidatePerfectLoc, highLocationConfig);
assertEqual(boostedLocScored.max_possible_score, 64, "boosted max score = 64");
assertEqual(boostedLocScored.match_score, 18, "boosted location score = 6 * 3 = 18");
assertEqual(boostedLocScored.match_percentage, 28, "boosted percentage = round(18/64 * 100) = 28%");

const noPhotoCandidate = { ...candidatePerfectLoc, user_id: 3, image_url: "" };
const penalized = scoreCandidate(
  baseUser,
  noPhotoCandidate,
  normalizeMyMatchesConfig({ missing_photo_penalty: 8 })
);
assertEqual(penalized.match_score, -2, "missing photo penalty subtracted from raw score");
assertEqual(penalized.match_percentage, 0, "percentage clamped at 0%");

/* ── 4. Strict Threshold, Priority Tie-Breaker & Top-N ────────────────────── */
console.log("\n📦 rankAndFilterMatches");

const strictConfig = normalizeMyMatchesConfig({
  min_score_threshold: 50,
  top_n: 2,
  priority_order: [
    "relationship_goals",
    "location",
    "career_education",
    "interests_hobbies",
    "lifestyle_personality",
  ],
});

const tieCandidates = [
  {
    user_id: 10,
    match_percentage: 60,
    match_score: 30,
    category_scores: { relationship_goals: 4, location: 6 },
  },
  {
    user_id: 11,
    match_percentage: 60,
    match_score: 30,
    category_scores: { relationship_goals: 8, location: 2 },
  },
  {
    user_id: 12,
    match_percentage: 49,
    match_score: 25,
    category_scores: { relationship_goals: 10, location: 6 },
  },
  {
    user_id: 13,
    match_percentage: 80,
    match_score: 42,
    category_scores: { relationship_goals: 6, location: 6 },
  },
];

const ranked = rankAndFilterMatches(tieCandidates, strictConfig);
assertEqual(
  ranked.map((r) => r.user_id),
  [13, 11],
  "strictly filters <50%, breaks 60% tie via priority_order[0], caps at top_n=2"
);

const strictEmpty = rankAndFilterMatches(
  [{ user_id: 20, match_percentage: 40, match_score: 20, category_scores: {} }],
  strictConfig
);
assertEqual(strictEmpty.length, 0, "strict threshold returns 0 matches when none qualify");

/* ── 5. Controller & Config Cache Integration (Mocked DB) ─────────────────── */
console.log("\n📦 getMyMatchesConfig & getUserMatches (mocked DB)");

const origQuery = pool.query.bind(pool);
try {
  invalidateMyMatchesConfigCache();

  const customDbConfig = {
    min_score_threshold: 30,
    top_n: 1,
    missing_photo_penalty: 0,
    categories: {
      location: { weight: 2, priority: "high" },
      career_education: { weight: 1, priority: "medium" },
      interests_hobbies: { weight: 1, priority: "medium" },
      relationship_goals: { weight: 1, priority: "medium" },
      lifestyle_personality: { weight: 0, priority: "low" },
    },
    priority_order: [
      "location",
      "career_education",
      "interests_hobbies",
      "relationship_goals",
      "lifestyle_personality",
    ],
  };

  // Max score = 6*(2*1.5) + 8*1 + 7*1 + 10*1 + 21*0 = 18 + 8 + 7 + 10 + 0 = 43
  pool.query = async (sql) => {
    if (sql.includes("my_matches_config")) {
      return { rows: [{ my_matches_config: customDbConfig }] };
    }
    if (sql.includes("WHERE user_id = $1")) {
      return { rows: [{ ...baseUser, interested_in: "Woman", show_only_preferred_gender: false }] };
    }
    return {
      rows: [
        { user_id: 101, first_name: "MatchHigh", country: "India", state: "Delhi", city: "New Delhi", image_url: "a.jpg" }, // 18/43 = 42%
        { user_id: 102, first_name: "MatchLow", country: "USA", image_url: "b.jpg" }, // 0/43 = 0%
        { user_id: 103, first_name: "MatchSecond", country: "India", state: "Delhi", city: "New Delhi", profession: "Engineer", image_url: "c.jpg" }, // (18+3)/43 = 49%
      ],
    };
  };

  const loaded = await getMyMatchesConfig();
  assertEqual(loaded.top_n, 1, "loads config from mocked DB");

  const req = { params: { userId: "1" }, user: { id: 1 } };
  let statusCode = null;
  let jsonBody = null;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(body) {
      jsonBody = body;
      return this;
    },
  };

  await getUserMatches(req, res);
  assertEqual(statusCode, 200, "getUserMatches returns 200");
  assertEqual(jsonBody.length, 1, "top_n=1 limits results to 1");
  assertEqual(jsonBody[0].user_id, 103, "highest scoring match returned first");
  assertEqual(jsonBody[0].match_percentage, 49, "match_percentage computed against dynamic max score (43)");
  assertEqual(jsonBody[0].max_possible_score, 43, "max_possible_score returned in payload");
  assertTrue(Boolean(jsonBody[0].category_scores), "category_scores included in payload");
} finally {
  pool.query = origQuery;
  invalidateMyMatchesConfigCache();
}

console.log(`\n${"─".repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
process.exit(failed > 0 ? 1 : 0);

