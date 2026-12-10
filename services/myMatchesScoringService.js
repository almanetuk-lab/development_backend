import { pool } from "../config/db.js";

/**
 * Category metadata and baseline field weights for My Matches scoring.
 * Baseline weights preserve the original rule-based point values:
 *   location: 6, career_education: 8, interests_hobbies: 7,
 *   relationship_goals: 10, lifestyle_personality: 21 (total = 52).
 */
export const MY_MATCHES_CATEGORY_META = {
  location: {
    key: "location",
    label: "Location",
    description: "Country, state, and city matches",
    baseMaxPoints: 6,
  },
  career_education: {
    key: "career_education",
    label: "Career & Education",
    description: "Profession, education, company, and shared skills",
    baseMaxPoints: 8,
  },
  interests_hobbies: {
    key: "interests_hobbies",
    label: "Interests & Hobbies",
    description: "Interests, hobbies, languages spoken, and love languages",
    baseMaxPoints: 7,
  },
  relationship_goals: {
    key: "relationship_goals",
    label: "Relationship Goals",
    description: "Goals, values, closeness style, religion, pets, smoking, and drinking",
    baseMaxPoints: 10,
  },
  lifestyle_personality: {
    key: "lifestyle_personality",
    label: "Lifestyle & Personality",
    description: "Marital status, children, age/height proximity, work/life rhythms, and bio",
    baseMaxPoints: 21,
  },
};

export const CATEGORY_KEYS = Object.keys(MY_MATCHES_CATEGORY_META);

export const PRIORITY_MULTIPLIERS = {
  high: 1.5,
  medium: 1.0,
  low: 0.5,
};

export const DEFAULT_MY_MATCHES_CONFIG = {
  min_score_threshold: 10, // 0–100 percentage; 10% ≈ legacy 5-point barrier
  top_n: 20,
  missing_photo_penalty: 1,
  categories: {
    location: { weight: 1, priority: "medium" },
    career_education: { weight: 1, priority: "medium" },
    interests_hobbies: { weight: 1, priority: "medium" },
    relationship_goals: { weight: 1, priority: "medium" },
    lifestyle_personality: { weight: 1, priority: "medium" },
  },
  priority_order: [
    "relationship_goals",
    "interests_hobbies",
    "career_education",
    "location",
    "lifestyle_personality",
  ],
};

const CACHE_TTL_MS = 30_000;
let cachedConfig = null;
let cachedAt = 0;

/* ---------- Helpers ---------- */

export function toArray(field) {
  let arr = [];
  if (!field) return arr;
  if (Array.isArray(field)) arr = field;
  else if (typeof field === "object" && field !== null) arr = Object.values(field);
  else {
    try {
      const parsed = JSON.parse(field);
      arr = Array.isArray(parsed) ? parsed : [];
    } catch {
      arr = [];
    }
  }
  return arr
    .map((item) => (typeof item === "string" ? item.trim().replace(/\s+/g, " ") : item))
    .filter((item) => item !== "" && item !== null && item !== undefined);
}

export function intersect(arr1, arr2) {
  if (!Array.isArray(arr1) || !Array.isArray(arr2)) return [];
  const cleanArr2 = arr2
    .filter((x) => typeof x === "string" || typeof x === "number")
    .map((x) => String(x).trim().toLowerCase());
  return arr1
    .filter((x) => typeof x === "string" || typeof x === "number")
    .filter((x) => cleanArr2.includes(String(x).trim().toLowerCase()));
}

export function isStringMatch(val1, val2) {
  if (val1 === undefined || val1 === null || val2 === undefined || val2 === null) return false;
  const s1 = String(val1).trim().toLowerCase();
  const s2 = String(val2).trim().toLowerCase();
  return s1 !== "" && s2 !== "" && s1 === s2;
}

/**
 * Normalize partial/raw config input into a complete, safe My Matches config.
 * Invalid/missing fields fall back to DEFAULT_MY_MATCHES_CONFIG.
 */
export function normalizeMyMatchesConfig(raw) {
  const input = raw && typeof raw === "object" ? raw : {};

  const rawThreshold = Number(input.min_score_threshold);
  const min_score_threshold = Number.isFinite(rawThreshold)
    ? Math.min(100, Math.max(0, Math.round(rawThreshold)))
    : DEFAULT_MY_MATCHES_CONFIG.min_score_threshold;

  const rawTopN = Number(input.top_n);
  const top_n = Number.isFinite(rawTopN)
    ? Math.min(100, Math.max(1, Math.round(rawTopN)))
    : DEFAULT_MY_MATCHES_CONFIG.top_n;

  const rawPenalty = Number(input.missing_photo_penalty);
  const missing_photo_penalty = Number.isFinite(rawPenalty)
    ? Math.min(20, Math.max(0, Number(rawPenalty.toFixed(2))))
    : DEFAULT_MY_MATCHES_CONFIG.missing_photo_penalty;

  const categories = {};
  const inputCats = input.categories && typeof input.categories === "object" ? input.categories : {};
  for (const key of CATEGORY_KEYS) {
    const def = DEFAULT_MY_MATCHES_CONFIG.categories[key];
    const entry = inputCats[key] && typeof inputCats[key] === "object" ? inputCats[key] : {};
    const w = Number(entry.weight);
    const weight = Number.isFinite(w)
      ? Math.min(5, Math.max(0, Number(w.toFixed(2))))
      : def.weight;
    const priority = PRIORITY_MULTIPLIERS[entry.priority] !== undefined
      ? entry.priority
      : def.priority;
    categories[key] = { weight, priority };
  }

  // Ensure priority_order is a valid permutation of all CATEGORY_KEYS
  const seen = new Set();
  const priority_order = [];
  if (Array.isArray(input.priority_order)) {
    for (const key of input.priority_order) {
      if (CATEGORY_KEYS.includes(key) && !seen.has(key)) {
        seen.add(key);
        priority_order.push(key);
      }
    }
  }
  for (const key of DEFAULT_MY_MATCHES_CONFIG.priority_order) {
    if (!seen.has(key)) {
      seen.add(key);
      priority_order.push(key);
    }
  }

  return {
    min_score_threshold,
    top_n,
    missing_photo_penalty,
    categories,
    priority_order,
  };
}

/**
 * Validate an admin update payload strictly (returns { ok, config } or { ok: false, error }).
 */
export function validateMyMatchesConfig(payload) {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "Invalid configuration payload" };
  }

  if (payload.min_score_threshold !== undefined) {
    const t = Number(payload.min_score_threshold);
    if (!Number.isFinite(t) || t < 0 || t > 100) {
      return { ok: false, error: "min_score_threshold must be between 0 and 100" };
    }
  }

  if (payload.top_n !== undefined) {
    const n = Number(payload.top_n);
    if (!Number.isFinite(n) || n < 1 || n > 100) {
      return { ok: false, error: "top_n must be between 1 and 100" };
    }
  }

  if (payload.missing_photo_penalty !== undefined) {
    const p = Number(payload.missing_photo_penalty);
    if (!Number.isFinite(p) || p < 0 || p > 20) {
      return { ok: false, error: "missing_photo_penalty must be between 0 and 20" };
    }
  }

  if (payload.categories !== undefined) {
    if (!payload.categories || typeof payload.categories !== "object" || Array.isArray(payload.categories)) {
      return { ok: false, error: "categories must be an object" };
    }
    for (const [key, val] of Object.entries(payload.categories)) {
      if (!CATEGORY_KEYS.includes(key)) {
        return { ok: false, error: `Unknown category: ${key}` };
      }
      if (!val || typeof val !== "object") {
        return { ok: false, error: `Invalid category config for ${key}` };
      }
      if (val.weight !== undefined) {
        const w = Number(val.weight);
        if (!Number.isFinite(w) || w < 0 || w > 5) {
          return { ok: false, error: `Weight for ${key} must be between 0 and 5` };
        }
      }
      if (val.priority !== undefined && PRIORITY_MULTIPLIERS[val.priority] === undefined) {
        return { ok: false, error: `Priority for ${key} must be high, medium, or low` };
      }
    }
  }

  const normalized = normalizeMyMatchesConfig(payload);
  const maxPossible = getMaxPossibleScore(normalized);
  if (maxPossible <= 0) {
    return { ok: false, error: "At least one category must have a weight greater than 0" };
  }

  return { ok: true, config: normalized };
}

export function getEffectiveCategoryMultiplier(catConfig) {
  const weight = catConfig?.weight ?? 1;
  const priorityMult = PRIORITY_MULTIPLIERS[catConfig?.priority] ?? 1;
  return weight * priorityMult;
}

export function getMaxPossibleScore(config) {
  let maxScore = 0;
  for (const key of CATEGORY_KEYS) {
    const meta = MY_MATCHES_CATEGORY_META[key];
    const mult = getEffectiveCategoryMultiplier(config.categories[key]);
    maxScore += meta.baseMaxPoints * mult;
  }
  return Number(maxScore.toFixed(2));
}

/* ---------- DB Config Cache ---------- */

export function invalidateMyMatchesConfigCache() {
  cachedConfig = null;
  cachedAt = 0;
}

export async function getMyMatchesConfig(dbPool = pool) {
  if (cachedConfig && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedConfig;
  }
  try {
    const { rows } = await dbPool.query(
      "SELECT my_matches_config FROM configurations WHERE id = 1 LIMIT 1"
    );
    const raw = rows[0]?.my_matches_config || null;
    const normalized = normalizeMyMatchesConfig(raw);
    cachedConfig = normalized;
    cachedAt = Date.now();
    return normalized;
  } catch (err) {
    console.warn("⚠️ Failed to load my_matches_config, using defaults:", err.message);
    return normalizeMyMatchesConfig(null);
  }
}

/* ---------- Scoring Engine ---------- */

/**
 * Compute base (unweighted) earned points per category for a candidate relative to user.
 */
export function computeBaseCategoryPoints(user, candidate, userArrays) {
  const cInterests = toArray(candidate.interests);
  const cHobbies = toArray(candidate.hobbies);
  const cSkills = toArray(candidate.skills);
  const cLanguages = toArray(candidate.languages_spoken);
  const cLoveLanguages = toArray(candidate.love_language_affection);

  // 1. Location (max 6)
  let location = 0;
  if (isStringMatch(user.country, candidate.country)) location += 2;
  if (isStringMatch(user.state, candidate.state)) location += 2;
  if (isStringMatch(user.city, candidate.city)) location += 2;

  // 2. Career & Education (max 8)
  let career_education = 0;
  if (isStringMatch(user.profession, candidate.profession)) career_education += 3;
  if (isStringMatch(user.education, candidate.education)) career_education += 2;
  if (isStringMatch(user.company, candidate.company)) career_education += 1;
  if (intersect(userArrays.skills, cSkills).length > 0) career_education += 2;

  // 3. Interests & Hobbies (max 7)
  let interests_hobbies = 0;
  if (intersect(userArrays.interests, cInterests).length > 0) interests_hobbies += 3;
  if (intersect(userArrays.hobbies, cHobbies).length > 0) interests_hobbies += 2;
  if (intersect(userArrays.languages, cLanguages).length > 0) interests_hobbies += 1;
  if (intersect(userArrays.loveLanguages, cLoveLanguages).length > 0) interests_hobbies += 1;

  // 4. Relationship Goals (max 10)
  let relationship_goals = 0;
  if (isStringMatch(user.relationship_goal, candidate.relationship_goal)) relationship_goals += 2;
  if (isStringMatch(user.relationship_values, candidate.relationship_values)) relationship_goals += 2;
  if (isStringMatch(user.preference_of_closeness, candidate.preference_of_closeness)) relationship_goals += 1;
  if (isStringMatch(user.approach_to_physical_closeness, candidate.approach_to_physical_closeness)) relationship_goals += 1;
  if (isStringMatch(user.religious_belief, candidate.religious_belief)) relationship_goals += 1;
  if (isStringMatch(user.pets_preference, candidate.pets_preference)) relationship_goals += 1;
  if (isStringMatch(user.smoking, candidate.smoking)) relationship_goals += 1;
  if (isStringMatch(user.drinking, candidate.drinking)) relationship_goals += 1;

  // 5. Lifestyle & Personality (max 21)
  let lifestyle_personality = 0;
  if (isStringMatch(user.marital_status, candidate.marital_status)) lifestyle_personality += 2;
  if (isStringMatch(user.children_preference, candidate.children_preference)) lifestyle_personality += 2;
  if (user.age && candidate.age) {
    const ageDiff = Math.abs(Number(user.age) - Number(candidate.age));
    if (!Number.isNaN(ageDiff) && ageDiff <= 5) lifestyle_personality += 2;
  }
  if (isStringMatch(user.self_expression, candidate.self_expression)) lifestyle_personality += 2;
  if (isStringMatch(user.freetime_style, candidate.freetime_style)) lifestyle_personality += 2;
  if (isStringMatch(user.work_environment, candidate.work_environment)) lifestyle_personality += 1;
  if (isStringMatch(user.interaction_style, candidate.interaction_style)) lifestyle_personality += 1;
  if (isStringMatch(user.career_decision_style, candidate.career_decision_style)) lifestyle_personality += 1;
  if (isStringMatch(user.work_demand_response, candidate.work_demand_response)) lifestyle_personality += 1;
  if (isStringMatch(user.values_in_others, candidate.values_in_others)) lifestyle_personality += 1;
  if (isStringMatch(user.relationship_pace, candidate.relationship_pace)) lifestyle_personality += 1;
  if (user.height && candidate.height) {
    const heightDiff = Math.abs(Number(user.height) - Number(candidate.height));
    if (!Number.isNaN(heightDiff) && heightDiff <= 5) lifestyle_personality += 1;
  }
  if (isStringMatch(user.life_rhythms, candidate.life_rhythms)) lifestyle_personality += 1;
  if (isStringMatch(user.ways_i_spend_time, candidate.ways_i_spend_time)) lifestyle_personality += 1;
  if (isStringMatch(user.work_rhythm, candidate.work_rhythm)) lifestyle_personality += 1;
  if (isStringMatch(user.about_me, candidate.about_me)) lifestyle_personality += 1;

  return {
    location,
    career_education,
    interests_hobbies,
    relationship_goals,
    lifestyle_personality,
    parsedArrays: {
      interests: cInterests,
      hobbies: cHobbies,
      skills: cSkills,
      languages: cLanguages,
      loveLanguages: cLoveLanguages,
    },
  };
}

/**
 * Score a candidate against `user` using the active My Matches config.
 */
export function scoreCandidate(user, candidate, config, userArrays) {
  const arrays = userArrays || {
    interests: toArray(user.interests),
    hobbies: toArray(user.hobbies),
    skills: toArray(user.skills),
    languages: toArray(user.languages_spoken),
    loveLanguages: toArray(user.love_language_affection),
  };

  const base = computeBaseCategoryPoints(user, candidate, arrays);
  const category_scores = {};
  let weightedSum = 0;

  for (const key of CATEGORY_KEYS) {
    const mult = getEffectiveCategoryMultiplier(config.categories[key]);
    const earned = Number((base[key] * mult).toFixed(2));
    category_scores[key] = earned;
    weightedSum += earned;
  }

  const penalty = !candidate.image_url ? config.missing_photo_penalty : 0;
  const rawScore = Number((weightedSum - penalty).toFixed(2));
  const maxPossibleScore = getMaxPossibleScore(config);
  const matchPercentage = maxPossibleScore > 0
    ? Math.max(0, Math.min(100, Math.round((rawScore / maxPossibleScore) * 100)))
    : 0;

  return {
    match_score: rawScore,
    match_percentage: matchPercentage,
    max_possible_score: maxPossibleScore,
    category_scores,
    parsedArrays: base.parsedArrays,
  };
}

/**
 * Filter by strict percentage threshold, sort by score + priority tie-breakers, and slice to top_n.
 */
export function rankAndFilterMatches(scoredMatches, config) {
  const threshold = config.min_score_threshold;
  const order = config.priority_order;

  return scoredMatches
    .filter((m) => m.match_percentage >= threshold)
    .sort((a, b) => {
      if (b.match_percentage !== a.match_percentage) {
        return b.match_percentage - a.match_percentage;
      }
      if (b.match_score !== a.match_score) {
        return b.match_score - a.match_score;
      }
      // Tie-breaker: compare earned category scores in admin priority order
      for (const key of order) {
        const scoreA = a.category_scores?.[key] ?? 0;
        const scoreB = b.category_scores?.[key] ?? 0;
        if (scoreB !== scoreA) {
          return scoreB - scoreA;
        }
      }
      return 0;
    })
    .slice(0, config.top_n);
}

