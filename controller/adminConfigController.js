import { pool } from "../config/db.js";
import { logAuditEvent } from "../utils/auditLogger.js";
import {
  DEFAULT_MY_MATCHES_CONFIG,
  MY_MATCHES_CATEGORY_META,
  PRIORITY_MULTIPLIERS,
  getMaxPossibleScore,
  getMyMatchesConfig,
  invalidateMyMatchesConfigCache,
  validateMyMatchesConfig,
} from "../services/myMatchesScoringService.js";
import {
  DEFAULT_STRIPE_CONFIG,
  SUPPORTED_CURRENCIES,
  getStripeConfig,
  invalidateStripeConfigCache,
  validateStripeConfig,
} from "../services/stripeConfigService.js";

// 🔹 Update member approval setting
export const updateMemberApproval = async (req, res) => {
  // Implementation for updating member approval settings
  try {
    
    const settingkeys  = req.body;
    const memberkeys = ['member_approval','check_video_call_limit','check_audio_call_limit','check_search_limit','check_message_limit'];
    //console.log("keys",settingkeys);

      
    for (const key in settingkeys) {
      if (!memberkeys.includes(key)) {
        return  res.status(400).json({ message: `Invalid key: ${key}` });
      }
      if (settingkeys[key] !== 0 && settingkeys[key] !== 1) {
        return res.status(400).json({ message: `Invalid value for ${key}` });
      }
    }
  
    await pool.query(
      `
      UPDATE configurations
      SET member_approval = $1,
      check_video_call_limit = $2,
      check_audio_call_limit = $3,
      check_search_limit = $4,
      check_message_limit = $5
      WHERE id = 1
      `,
      [settingkeys.member_approval, settingkeys.check_video_call_limit, settingkeys.check_audio_call_limit, settingkeys.check_search_limit, settingkeys.check_message_limit]
    );

    res.json({
      success: true,
      message: "Setting updated successfully",
      member_approval: settingkeys.member_approval,
      check_video_call_limit: settingkeys.check_video_call_limit,
      check_audio_call_limit: settingkeys.check_audio_call_limit,
      check_search_limit: settingkeys.check_search_limit,
      check_message_limit: settingkeys.check_message_limit,
    });
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Server error" });
  }
};

// 🔹 Get member approval setting
export const getMemberApproval = async (req, res) => {
  try {
    const result = await pool.query(
      "SELECT * FROM configurations WHERE id = 1"
    );

    const {member_approval, check_video_call_limit, check_audio_call_limit, check_search_limit, check_message_limit } = result.rows[0];

    res.json({
       member_approval,
       check_video_call_limit,
       check_audio_call_limit,
       check_search_limit,
       check_message_limit
    });
  } catch (error) {
    console.error("Get setting error:", error);
    res.status(500).json({ message: "Server error" });
  }
};

// 🔹 Get My Matches dynamic scoring, threshold & priority settings
export const getMyMatchesSettings = async (req, res) => {
  try {
    const config = await getMyMatchesConfig();
    return res.json({
      config,
      defaults: DEFAULT_MY_MATCHES_CONFIG,
      meta: {
        categories: MY_MATCHES_CATEGORY_META,
        priority_multipliers: PRIORITY_MULTIPLIERS,
        max_possible_score: getMaxPossibleScore(config),
      },
    });
  } catch (error) {
    console.error("Get My Matches settings error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// 🔹 Update My Matches dynamic scoring, threshold & priority settings
export const updateMyMatchesSettings = async (req, res) => {
  try {
    const validation = validateMyMatchesConfig(req.body);
    if (!validation.ok) {
      return res.status(400).json({ message: validation.error });
    }

    const { config } = validation;
    await pool.query(
      `UPDATE configurations SET my_matches_config = $1::jsonb WHERE id = 1`,
      [JSON.stringify(config)]
    );

    invalidateMyMatchesConfigCache();

    const adminId = req.admin?.id || req.admin?.adminId || null;
    logAuditEvent(adminId, "MY_MATCHES_CONFIG_UPDATE", config, req);

    return res.json({
      success: true,
      message: "My Matches settings updated successfully",
      config,
      meta: {
        categories: MY_MATCHES_CATEGORY_META,
        priority_multipliers: PRIORITY_MULTIPLIERS,
        max_possible_score: getMaxPossibleScore(config),
      },
    });
  } catch (error) {
    console.error("Update My Matches settings error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// 🔹 Get Stripe Checkout & payment add-on settings
export const getStripeSettings = async (req, res) => {
  try {
    const config = await getStripeConfig();
    return res.json({
      config,
      defaults: DEFAULT_STRIPE_CONFIG,
      meta: {
        currencies: SUPPORTED_CURRENCIES,
      },
    });
  } catch (error) {
    console.error("Get Stripe settings error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};

// 🔹 Update Stripe Checkout & payment add-on settings
export const updateStripeSettings = async (req, res) => {
  try {
    const validation = validateStripeConfig(req.body);
    if (!validation.ok) {
      return res.status(400).json({ message: validation.error });
    }

    const { config } = validation;
    await pool.query(
      `UPDATE configurations SET stripe_config = $1::jsonb WHERE id = 1`,
      [JSON.stringify(config)]
    );

    invalidateStripeConfigCache();

    const adminId = req.admin?.id || req.admin?.adminId || null;
    logAuditEvent(adminId, "STRIPE_CONFIG_UPDATE", config, req);

    return res.json({
      success: true,
      message: "Stripe payment settings updated successfully",
      config,
      meta: {
        currencies: SUPPORTED_CURRENCIES,
      },
    });
  } catch (error) {
    console.error("Update Stripe settings error:", error);
    return res.status(500).json({ message: "Server error" });
  }
};


