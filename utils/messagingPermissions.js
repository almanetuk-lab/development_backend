// Pure subscription-plan gender messaging permission helpers.
// No imports on purpose: safe to use from hermetic unit tests and low-level modules.

export const DEFAULT_MESSAGING_PERMISSIONS = Object.freeze({
  male: true,
  female: true,
});

export const MESSAGING_GENDER_BLOCKED_CODE = "MESSAGING_GENDER_BLOCKED";

const PRESET_MAP = {
  both_allowed: { male: true, female: true },
  all: { male: true, female: true },
  both: { male: true, female: true },
  male_only: { male: true, female: false },
  female_only: { male: false, female: true },
  both_blocked: { male: false, female: false },
  none: { male: false, female: false },
};

const toAllowedBool = (val, fallback = true) => {
  if (val === undefined || val === null) return fallback;
  if (typeof val === "boolean") return val;
  if (typeof val === "number") return val !== 0;
  if (typeof val === "string") {
    const cleaned = val.trim().toLowerCase();
    if (cleaned === "false" || cleaned === "0" || cleaned === "blocked" || cleaned === "no") {
      return false;
    }
    if (cleaned === "true" || cleaned === "1" || cleaned === "allowed" || cleaned === "yes") {
      return true;
    }
  }
  return Boolean(val);
};

/**
 * Normalizes any messaging_permissions value (JSON string, preset string, object,
 * or null/undefined) into `{ male: boolean, female: boolean }`.
 * Missing/legacy values default to allowing both Male and Female users.
 */
export const normalizeMessagingPermissions = (raw) => {
  if (raw === undefined || raw === null || raw === "") {
    return { ...DEFAULT_MESSAGING_PERMISSIONS };
  }

  let value = raw;
  if (typeof value === "string") {
    const trimmed = value.trim();
    const preset = PRESET_MAP[trimmed.toLowerCase()];
    if (preset) return { ...preset };
    try {
      value = JSON.parse(trimmed);
    } catch {
      return { ...DEFAULT_MESSAGING_PERMISSIONS };
    }
  }

  if (typeof value === "string") {
    const preset = PRESET_MAP[value.trim().toLowerCase()];
    return preset ? { ...preset } : { ...DEFAULT_MESSAGING_PERMISSIONS };
  }

  if (typeof value !== "object" || Array.isArray(value)) {
    return { ...DEFAULT_MESSAGING_PERMISSIONS };
  }

  return {
    male: toAllowedBool(value.male, true),
    female: toAllowedBool(value.female, true),
  };
};

/**
 * Returns a human-readable preset key and label for a plan's messaging permissions.
 */
export const getMessagingPermissionSummary = (raw) => {
  const perms = normalizeMessagingPermissions(raw);
  if (perms.male && perms.female) {
    return { key: "both_allowed", label: "Both Allowed (Male & Female)", permissions: perms };
  }
  if (perms.male && !perms.female) {
    return { key: "male_only", label: "Male Allowed, Female Blocked", permissions: perms };
  }
  if (!perms.male && perms.female) {
    return { key: "female_only", label: "Female Allowed, Male Blocked", permissions: perms };
  }
  return { key: "both_blocked", label: "Both Blocked (Male & Female)", permissions: perms };
};

/**
 * Evaluates whether a user with `userGender` is permitted to send messages
 * under a plan with `messagingPermissions`.
 */
export const evaluateMessagingPermission = (messagingPermissions, userGender) => {
  const perms = normalizeMessagingPermissions(messagingPermissions);
  const normalizedGender = String(userGender ?? "").trim().toLowerCase();

  if (normalizedGender === "male") {
    const allowed = perms.male;
    return {
      allowed,
      reason: allowed
        ? null
        : "Male users are blocked from sending messages under your current subscription plan.",
      permissions: perms,
      gender: "Male",
    };
  }

  if (normalizedGender === "female") {
    const allowed = perms.female;
    return {
      allowed,
      reason: allowed
        ? null
        : "Female users are blocked from sending messages under your current subscription plan.",
      permissions: perms,
      gender: "Female",
    };
  }

  // Non-Binary / Other / unset profile gender: only blocked when both Male and Female are blocked
  if (!perms.male && !perms.female) {
    return {
      allowed: false,
      reason: "Messaging is blocked for all users under your current subscription plan.",
      permissions: perms,
      gender: userGender || null,
    };
  }

  return {
    allowed: true,
    reason: null,
    permissions: perms,
    gender: userGender || null,
  };
};

