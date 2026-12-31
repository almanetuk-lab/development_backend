/**
 * unifiedProfileAiService.js
 * ─────────────────────────────────────────────────────────────
 * Consolidates multiple profile-level Gemini text calls into ONE single
 * structured JSON call, preserving exact schemas, validators, and fallbacks
 * from the individual services:
 *
 *  - analyzeProfileUnified(profileData, prompts, options)
 *      5 text calls (NER + Intent + Context + Sentiment + Digital Twin) → 1 call
 *  - analyzeRegistrationUnified(profileData)
 *      2 text calls (Intent + Context) → 1 call
 * ─────────────────────────────────────────────────────────────
 */
import crypto from "crypto";
import { generateContentWithFallback } from "../config/geminiConfig.js";
import {
  DEFAULT_INTENT_TAGS,
  DEFAULT_CONFIDENCE_SCORE,
  DEFAULT_CONTEXTUAL_TAGS,
  validateAndNormalize,
  validateAndNormalizeContextual,
} from "./geminiService.js";
import {
  DEFAULT_NORMALIZED_ENTITIES,
  validateAndNormalizeEntities,
} from "./entityRecognitionService.js";
import {
  DEFAULT_SENTIMENT_AUDIT,
  validateAndNormalizeSentiment,
} from "./sentimentAuditService.js";
import { isSentimentAuditEnabled } from "../config/sentimentConfig.js";
import { validateBurnoutCurve } from "./digitalTwinService.js";

const extractJsonFromText = (text) => {
  if (!text || typeof text !== "string") return null;
  const cleaned = text.replace(/```json/gi, "").replace(/```/g, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  return cleaned.slice(start, end + 1);
};

function buildProfileContextText(profileData, prompts = null) {
  const parts = [];
  if (profileData && typeof profileData === "object") {
    const fieldMap = [
      ["profession", "Profession/Title"],
      ["position", "Position"],
      ["company", "Company"],
      ["company_type", "Company Type"],
      ["experience", "Years Experience"],
      ["education", "Education"],
      ["professional_identity", "Professional Identity"],
      ["city", "City"],
      ["state", "State"],
      ["country", "Country"],
      ["work_environment", "Work Environment"],
      ["work_rhythm", "Work Rhythm"],
      ["career_decision_style", "Career Decision Style"],
      ["work_demand_response", "Work Demand Response"],
      ["relationship_goal", "Relationship Goal"],
      ["relationship_values", "Relationship Values"],
      ["relationship_pace", "Relationship Pace"],
      ["love_language_affection", "Love Language"],
      ["preference_of_closeness", "Closeness Preference"],
      ["interaction_style", "Interaction Style"],
      ["self_expression", "Self Expression"],
      ["freetime_style", "Free Time Style"],
      ["health_activity_level", "Health & Activity"],
      ["life_rhythms", "Life Rhythms"],
      ["about_me", "Bio/About Me"],
    ];

    for (const [key, label] of fieldMap) {
      const val = profileData[key];
      if (val !== undefined && val !== null && val !== "") {
        parts.push(`${label}: ${typeof val === "object" ? JSON.stringify(val) : val}`);
      }
    }
  }

  if (prompts && typeof prompts === "object" && Object.keys(prompts).length > 0) {
    const qaLines = Object.entries(prompts)
      .filter(([, ans]) => ans && String(ans).trim().length > 0)
      .map(([q, ans]) => `- ${q}: ${ans}`);
    if (qaLines.length > 0) {
      parts.push(`Q&A Prompts:\n${qaLines.join("\n")}`);
    }
  }

  return parts.join("\n");
}

function buildContentHash(text) {
  return crypto.createHash("sha256").update(String(text || "")).digest("hex").slice(0, 16);
}

/**
 * Unified Profile Save AI Call:
 * Combines NER, Intent Tags, Contextual Metadata, Sentiment Audit (optional),
 * and Digital Twin + 12-month burnout curve into 1 Gemini text call.
 */
export const analyzeProfileUnified = async (
  profileData,
  prompts = null,
  { includeSentiment = isSentimentAuditEnabled(), includeTwin = true, existingTwin = null } = {}
) => {
  const contextText = buildProfileContextText(profileData, prompts);
  const contentHash = buildContentHash(contextText);
  const existingBurnoutCurve = validateBurnoutCurve(existingTwin?.burnout_curve);

  if (!contextText.trim()) {
    return {
      normalized_entities: DEFAULT_NORMALIZED_ENTITIES,
      intent_tags: DEFAULT_INTENT_TAGS,
      confidence_score: DEFAULT_CONFIDENCE_SCORE,
      contextual_tags: DEFAULT_CONTEXTUAL_TAGS,
      sentiment_audit: includeSentiment ? { ...DEFAULT_SENTIMENT_AUDIT, fallback_reason: "empty_input" } : null,
      digital_twin: null,
      unified_used: false,
    };
  }

  const sentimentSection = includeSentiment
    ? `,
  "sentiment_audit": {
    "primary_tone": "Balanced|Calm|Optimistic|Anxious|Stressed|Overwhelmed|Frustrated|Lonely|Guarded|Reflective|Hopeful|Content|Energetic|Burned_Out",
    "secondary_tone": "string or null",
    "emotional_resilience": "High|Moderate|Low",
    "stress_level": "Low|Moderate|High|Critical",
    "communication_style": "Direct|Empathetic|Analytical|Expressive|Reserved|Collaborative|Calm|Friendly",
    "conflict_resolution_style": "Collaborative|Avoidant|Direct|Reflective|Supportive|Calm",
    "lifestyle_friction": "Low|Moderate|High",
    "confidence_score": 0.75,
    "emotional_need": "Stability|Reassurance|Growth|Space|Connection|Playfulness|Understanding",
    "burnout_signals": [],
    "recommended_partner_traits": []
  }`
    : "";

  const twinSection = includeTwin
    ? `,
  "digital_twin": {
    "professional_ambition": "String describing ambition",
    "lifestyle_rhythms": "String describing daily rhythms",
    "emotional_architecture": "String describing emotional style",
    "relationship_intent": "String describing what they seek",
    "communication_style": "String describing how they communicate",
    "social_energy": "String describing their social capacity",
    "stress_cycle": "String describing stress triggers and recovery",
    "career_context": "String describing their work environment",
    "personal_growth_indicators": "String describing growth areas",
    "current_state_summary": "A cohesive 2-sentence summary of their current psychological state",
    "burnout_curve": {
      "jan": 0, "feb": 0, "mar": 0, "apr": 0, "may": 0, "jun": 0,
      "jul": 0, "aug": 0, "sep": 0, "oct": 0, "nov": 0, "dec": 0
    },
    "memory": {
      "events": ["Array of 1-2 recent profile shifts or realizations"]
    }
  }`
    : "";

  const prompt = `You are the unified AI profile analysis engine for Intentional Connection.
Analyze the user profile below and return ONE valid JSON object containing all requested sections.
Return ONLY raw JSON (no markdown, no explanation).

REQUIRED JSON SCHEMA:
{
  "normalized_entities": {
    "career_tier": "Executive|Founder/Entrepreneur|Senior Leadership|Mid-Level Manager|Professional/Specialist|Early Career/Entry|Student/Academic|Creative/Freelance|Other",
    "industry_cluster": "Tech/Engineering|Finance/Consulting|Healthcare/Medical|Creative/Media|Education/Research|Business/Operations|Legal/Policy|Service/Hospitality|Other",
    "professional_cluster": "Short specific cluster label",
    "seniority_level": "C-Suite/VP|Director/Head|Senior|Mid-Level|Junior/Associate|Student|Independent",
    "work_environment": "Corporate|Startup|Remote/Flexible|Academic|Clinical|Freelance|Standard",
    "income_band_estimate": "High|Upper-Middle|Average|Entry|Variable",
    "career_stability": "High|Stable|Dynamic|Transitional",
    "work_intensity": "High|Moderate-High|Balanced|Flexible"
  },
  "intent_tags": {
    "ambition_level": "High|Moderate|Low|Growth-Oriented",
    "stress_cycle": "High|Moderate|Balanced|Low",
    "social_preference": "Extroverted|Introverted|Ambivert|Moderate|Selective",
    "communication_style": "Direct|Reflective|Empathetic|Expressive|Friendly|Balanced",
    "relationship_intent": "Serious|Long-Term|Meaningful|Casual|Growth|Exploring"
  },
  "confidence_score": 0.80,
  "contextual_tags": {
    "city_energy": "Fast-Paced|Vibrant|Moderate|Calm|Quiet",
    "cost_of_living": "High|Moderate-High|Moderate|Affordable",
    "career_pressure": "High|Moderate-High|Moderate|Low",
    "commute_stress": "High|Moderate|Low|Minimal",
    "social_environment": "Bustling|Active|Balanced|Quiet|Intimate",
    "emotional_environment": "Supportive|Balanced|Independent|Grounded|Intense",
    "lifestyle_intensity": "High|Active|Balanced|Relaxed"
  }${sentimentSection}${twinSection}
}

${includeTwin && existingBurnoutCurve ? `EXISTING BURNOUT CURVE (reuse these exact 12 monthly numbers): ${JSON.stringify(existingBurnoutCurve)}\n` : ""}
USER PROFILE:
${contextText}`;

  try {
    const { text: rawText, modelName } = await generateContentWithFallback(prompt, {
      label: "UnifiedProfileAI",
      generationConfig: { responseMimeType: "application/json" },
    });

    const jsonString = extractJsonFromText(rawText);
    if (!jsonString) {
      throw new Error("Could not extract JSON block from unified Gemini response");
    }

    const parsed = JSON.parse(jsonString);

    const normalized_entities = validateAndNormalizeEntities(parsed.normalized_entities);
    const intent_tags = validateAndNormalize(parsed.intent_tags);
    const rawConf = Number(parsed.confidence_score);
    const confidence_score =
      Number.isFinite(rawConf) && rawConf >= 0.1 && rawConf <= 1
        ? Number(rawConf.toFixed(2))
        : DEFAULT_CONFIDENCE_SCORE;
    const contextual_tags = validateAndNormalizeContextual(parsed.contextual_tags);

    let sentiment_audit = null;
    if (includeSentiment) {
      sentiment_audit = validateAndNormalizeSentiment(parsed.sentiment_audit);
      sentiment_audit.profile_hash = contentHash;
    }

    const digital_twin =
      includeTwin && parsed.digital_twin && typeof parsed.digital_twin === "object"
        ? parsed.digital_twin
        : null;

    console.log(`✅ [UnifiedProfileAI] Completed 5-in-1 profile analysis in 1 Gemini call (${modelName}).`);

    return {
      normalized_entities,
      intent_tags,
      confidence_score,
      contextual_tags,
      sentiment_audit,
      digital_twin,
      unified_used: true,
    };
  } catch (err) {
    console.warn(`⚠️ [UnifiedProfileAI] Failed, returning safe defaults:`, err.message);
    return {
      normalized_entities: DEFAULT_NORMALIZED_ENTITIES,
      intent_tags: DEFAULT_INTENT_TAGS,
      confidence_score: DEFAULT_CONFIDENCE_SCORE,
      contextual_tags: DEFAULT_CONTEXTUAL_TAGS,
      sentiment_audit: includeSentiment
        ? { ...DEFAULT_SENTIMENT_AUDIT, fallback_reason: `unified_error: ${err.message}` }
        : null,
      digital_twin: null,
      unified_used: false,
    };
  }
};

/**
 * Unified Registration AI Call:
 * Combines Intent Tags + Contextual Metadata into 1 Gemini text call.
 */
export const analyzeRegistrationUnified = async (profileData) => {
  const contextText = buildProfileContextText(profileData);
  if (!contextText.trim()) {
    return {
      intent_tags: DEFAULT_INTENT_TAGS,
      confidence_score: DEFAULT_CONFIDENCE_SCORE,
      contextual_tags: DEFAULT_CONTEXTUAL_TAGS,
    };
  }

  const prompt = `Analyze this new user's registration bio and return ONE valid JSON object (no markdown):
{
  "intent_tags": {
    "ambition_level": "High|Moderate|Low|Growth-Oriented",
    "stress_cycle": "High|Moderate|Balanced|Low",
    "social_preference": "Extroverted|Introverted|Ambivert|Moderate|Selective",
    "communication_style": "Direct|Reflective|Empathetic|Expressive|Friendly|Balanced",
    "relationship_intent": "Serious|Long-Term|Meaningful|Casual|Growth|Exploring"
  },
  "confidence_score": 0.70,
  "contextual_tags": {
    "city_energy": "Fast-Paced|Vibrant|Moderate|Calm|Quiet",
    "cost_of_living": "High|Moderate-High|Moderate|Affordable",
    "career_pressure": "High|Moderate-High|Moderate|Low",
    "commute_stress": "High|Moderate|Low|Minimal",
    "social_environment": "Bustling|Active|Balanced|Quiet|Intimate",
    "emotional_environment": "Supportive|Balanced|Independent|Grounded|Intense",
    "lifestyle_intensity": "High|Active|Balanced|Relaxed"
  }
}

USER REGISTRATION DATA:
${contextText}`;

  try {
    const { text: rawText, modelName } = await generateContentWithFallback(prompt, {
      label: "UnifiedRegistrationAI",
      generationConfig: { responseMimeType: "application/json" },
    });

    const jsonString = extractJsonFromText(rawText);
    if (!jsonString) {
      throw new Error("Could not extract JSON from unified registration response");
    }

    const parsed = JSON.parse(jsonString);
    const intent_tags = validateAndNormalize(parsed.intent_tags);
    const rawConf = Number(parsed.confidence_score);
    const confidence_score =
      Number.isFinite(rawConf) && rawConf >= 0.1 && rawConf <= 1
        ? Number(rawConf.toFixed(2))
        : DEFAULT_CONFIDENCE_SCORE;
    const contextual_tags = validateAndNormalizeContextual(parsed.contextual_tags);

    console.log(`✅ [UnifiedRegistrationAI] Completed 2-in-1 analysis in 1 Gemini call (${modelName}).`);
    return { intent_tags, confidence_score, contextual_tags };
  } catch (err) {
    console.warn(`⚠️ [UnifiedRegistrationAI] Failed, using defaults:`, err.message);
    return {
      intent_tags: DEFAULT_INTENT_TAGS,
      confidence_score: DEFAULT_CONFIDENCE_SCORE,
      contextual_tags: DEFAULT_CONTEXTUAL_TAGS,
    };
  }
};

