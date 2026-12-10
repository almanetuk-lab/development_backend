import { pool } from "../config/db.js";
import { notUnavailableSql } from "../utils/banRules.js";
import { eligiblePaidPlanSql } from "../utils/planEligibility.js";
import { genderFilterSql } from "../utils/genderPreference.js";
import { computeDistanceMeters } from "../utils/distance.js";
import {
  getMyMatchesConfig,
  rankAndFilterMatches,
  scoreCandidate,
  toArray,
} from "../services/myMatchesScoringService.js";

/* ---------- Controller ---------- */

export const getUserMatches = async (req, res) => {
  const userId = req.params.userId;

  // Verify that the requested userId matches the authenticated user's ID
  const authUserId = req.user?.user_id || req.user?.id;
  if (!authUserId || String(authUserId) !== String(userId)) {
    return res.status(403).json({
      message: "Forbidden: You can only request matches for your own account.",
    });
  }

  try {
    // 1️⃣ Fetch logged-in user profile & active admin matching config
    const [userResult, config] = await Promise.all([
      pool.query(`SELECT * FROM profiles WHERE user_id = $1`, [userId]),
      getMyMatchesConfig(),
    ]);

    const user = userResult.rows[0];
    if (!user) return res.status(404).json({ message: "User not found" });

    // 2️⃣ Parse array/JSON fields once for the requesting user
    const userArrays = {
      interests: toArray(user.interests),
      hobbies: toArray(user.hobbies),
      skills: toArray(user.skills),
      languages: toArray(user.languages_spoken),
      loveLanguages: toArray(user.love_language_affection),
    };

    // 3️⃣ Fetch all other active profiles, restricted to the preferred gender
    //     when the user has the filter on (utils/genderPreference.js)
    const genderFilter = genderFilterSql(user, "profiles", 2);
    const allUsersResult = await pool.query(
      `SELECT * FROM profiles
       WHERE user_id != $1 AND is_active = true AND ${notUnavailableSql("profiles.user_id")} AND ${eligiblePaidPlanSql("profiles.user_id")}
       ${genderFilter.sql}`,
      [userId, ...genderFilter.params]
    );

    const allUsers = allUsersResult.rows;

    // 4️⃣ Score candidates dynamically from admin config
    const matches = allUsers.map((u) => {
      const scored = scoreCandidate(user, u, config, userArrays);

      return {
        user_id: u.user_id,
        username: u.username,
        first_name: u.first_name,
        last_name: u.last_name,
        full_name:
          u.first_name && u.last_name
            ? `${u.first_name} ${u.last_name}`
            : u.username,
        gender: u.gender,
        age: u.age,
        marital_status: u.marital_status,
        children_preference: u.children_preference,
        city: u.city,
        state: u.state,
        country: u.country,
        profession: u.profession,
        company: u.company,
        education: u.education,
        interests: scored.parsedArrays.interests,
        hobbies: scored.parsedArrays.hobbies,
        skills: scored.parsedArrays.skills,
        languages_spoken: scored.parsedArrays.languages,
        love_language_affection: scored.parsedArrays.loveLanguages,
        relationship_goal: u.relationship_goal,
        relationship_values: u.relationship_values,
        preference_of_closeness: u.preference_of_closeness,
        approach_to_physical_closeness: u.approach_to_physical_closeness,
        pets_preference: u.pets_preference,
        religious_belief: u.religious_belief,
        smoking: u.smoking,
        drinking: u.drinking,
        self_expression: u.self_expression,
        freetime_style: u.freetime_style,
        work_environment: u.work_environment,
        interaction_style: u.interaction_style,
        career_decision_style: u.career_decision_style,
        work_demand_response: u.work_demand_response,
        values_in_others: u.values_in_others,
        relationship_pace: u.relationship_pace,
        height: u.height,
        life_rhythms: u.life_rhythms,
        ways_i_spend_time: u.ways_i_spend_time,
        work_rhythm: u.work_rhythm,
        about_me: u.about_me,
        zodiac_sign: u.zodiac_sign,
        image_url: u.image_url,
        match_score: scored.match_score,
        match_percentage: scored.match_percentage,
        max_possible_score: scored.max_possible_score,
        category_scores: scored.category_scores,
        distance_meters: computeDistanceMeters(
          user.latitude,
          user.longitude,
          u.latitude,
          u.longitude
        ),
      };
    });

    // 5️⃣ Strict threshold filter, priority sort & top_n slice
    const topMatches = rankAndFilterMatches(matches, config);

    return res.status(200).json(topMatches);
  } catch (err) {
    console.error("Error in getUserMatches:", err);
    return res.status(500).json({ message: "Server error" });
  }
};
