import { pool } from '../config/db.js';
import { isBanActive, notUnavailableSql } from '../utils/banRules.js';
import { eligiblePaidPlanSql } from '../utils/planEligibility.js';
import { hasEligiblePaidPlan } from '../services/planEligibilityService.js';
import { generateAndCacheCompatibility } from './matchController.js';
import { logAuditEvent } from '../utils/auditLogger.js';
import { computeTrustStatus } from '../services/trustService.js';

//Get specific Users and Profile table:
export const userProfile = async (req, res) => {
    let { userId } = req.params;
    let q = `
      SELECT
        u.id         AS user_id,
        u.email,
        u.status,
        u.banned_until,
        u.deleted_at,
        u.trust_score,
        u.created_at AS registered_at,

        p.id         AS profile_id,
        p.first_name,
        p.last_name,
        p.username,
        p.gender,
        p.dob,
        p.age,
        p.marital_status,
        p.height,
        p.zodiac_sign,
        p.languages_spoken,
        p.phone,
        p.country,
        p.state,
        p.city,
        p.pincode,
        p.address,
        p.headline,
        p.profession,
        p.professional_identity,
        p.company,
        p.position,
        p.company_type,
        p.experience,
        p.education,
        p.education_institution_name,
        p.about_me,
        p.hobbies,
        p.skills,
        p.interests,
        p.image_url,
        p.is_submitted,
        p.is_active,
        p.self_expression,
        p.freetime_style,
        p.health_activity_level,
        p.pets_preference,
        p.religious_belief,
        p.smoking,
        p.drinking,
        p.work_environment,
        p.interaction_style,
        p.work_rhythm,
        p.career_decision_style,
        p.work_demand_response,
        p.love_language_affection,
        p.preference_of_closeness,
        p.approach_to_physical_closeness,
        p.relationship_values,
        p.values_in_others,
        p.relationship_pace,
        p.interested_in,
        p.relationship_goal,
        p.children_preference,
        p.life_rhythms,
        p.ways_i_spend_time,
        p.latitude,
        p.longitude,
        p.updated_at
      FROM users AS u
      LEFT JOIN profiles AS p ON u.id = p.user_id
      WHERE u.id = $1
    `;

    let result = await pool.query(q, [userId]);
    let user = result.rows[0];
    if (!user) {
        return res.json({ message: "User does not exist" });
    }

    // Suspended, deleted, and non-paid-plan members are hidden from everyone else
    const currentUserId = req.user?.id;
    if (Number(currentUserId) !== Number(userId)) {
        if (isBanActive(user) || user.deleted_at || !(await hasEligiblePaidPlan(userId))) {
            return res.status(404).json({ message: "User does not exist" });
        }
    }
    delete user.banned_until;
    delete user.deleted_at;

    // Auto-generate compatibility in background when profile is viewed
    if (currentUserId && Number(currentUserId) !== Number(userId)) {
        console.log(`🧬 Profile View Trigger: Generating compatibility in background for viewer ${currentUserId} and target ${userId}...`);
        logAuditEvent(currentUserId, "PROFILE_VIEW", { viewed_user_id: userId }, req);
        generateAndCacheCompatibility(currentUserId, userId).catch(err => {
            console.error("❌ Background auto-generation error on profile view:", err.message);
        });
    }

    res.json(user);
};

// Get specific user's calculated trust status details:
export const getUserTrustStatus = async (req, res) => {
    try {
        const { userId } = req.params;
        const currentUserId = req.user?.id;
        if (Number(currentUserId) !== Number(userId)) {
            const targetCheck = await pool.query(
                `SELECT 1 FROM users WHERE id = $1 AND ${notUnavailableSql("users.id")} AND ${eligiblePaidPlanSql("users.id")}`,
                [userId]
            );
            if (targetCheck.rows.length === 0) {
                return res.status(404).json({ message: "User does not exist" });
            }
        }
        const status = await computeTrustStatus(userId);
        res.json(status);
    } catch (error) {
        console.error("Error fetching user trust status:", error);
        res.status(500).json({ error: "Internal Server Error" });
    }
};