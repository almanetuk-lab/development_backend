/**
 * stripeConfigService.js
 * ─────────────────────────────────────────────────────────────
 * Centralizes Admin-managed Stripe Checkout add-on settings stored in
 * `configurations.stripe_config` (JSONB), with in-memory TTL caching and
 * immediate cache invalidation on Admin update.
 *
 * `payment_method_types` is NEVER hardcoded so Stripe Dashboard continues
 * to dynamically manage all eligible payment methods (Cards, Apple Pay,
 * Google Pay, Link, Klarna, Revolut Pay, etc.).
 * ─────────────────────────────────────────────────────────────
 */
import { pool } from "../config/db.js";

export const SUPPORTED_CURRENCIES = [
  { code: "gbp", label: "GBP (£) — British Pound" },
  { code: "usd", label: "USD ($) — US Dollar" },
  { code: "eur", label: "EUR (€) — Euro" },
  { code: "inr", label: "INR (₹) — Indian Rupee" },
  { code: "cad", label: "CAD (C$) — Canadian Dollar" },
  { code: "aud", label: "AUD (A$) — Australian Dollar" },
];

export const BILLING_ADDRESS_OPTIONS = ["", "auto", "required"];

export const DEFAULT_STRIPE_CONFIG = Object.freeze({
  currency: "gbp",
  allow_promotion_codes: true,
  automatic_tax: false,
  invoice_creation: false,
  phone_number_collection: false,
  terms_of_service_consent: false,
  billing_address_collection: "",
  payment_method_configuration: "",
  customer_portal_url: "https://billing.stripe.com/p/login/5kQ9AVd8qe1lgsmfSQ0Jq00",
});

const CACHE_TTL_MS = 60 * 1000;
let cachedConfig = null;
let cachedAt = 0;

export function invalidateStripeConfigCache() {
  cachedConfig = null;
  cachedAt = 0;
}

function toBool(val, fallback) {
  if (typeof val === "boolean") return val;
  if (val === 1 || val === "1" || val === "true") return true;
  if (val === 0 || val === "0" || val === "false") return false;
  return fallback;
}

/**
 * Normalizes a raw config object against defaults without throwing.
 */
export function normalizeStripeConfig(raw) {
  const src = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {};

  const rawCurr = typeof src.currency === "string" ? src.currency.trim().toLowerCase() : "";
  const currency = /^[a-z]{3}$/.test(rawCurr) ? rawCurr : DEFAULT_STRIPE_CONFIG.currency;

  const rawBilling =
    typeof src.billing_address_collection === "string"
      ? src.billing_address_collection.trim().toLowerCase()
      : "";
  const billing_address_collection = BILLING_ADDRESS_OPTIONS.includes(rawBilling)
    ? rawBilling
    : DEFAULT_STRIPE_CONFIG.billing_address_collection;

  const rawPmc =
    typeof src.payment_method_configuration === "string"
      ? src.payment_method_configuration.trim()
      : "";
  const payment_method_configuration = /^pmc_[A-Za-z0-9_]+$/.test(rawPmc) ? rawPmc : "";

  let customer_portal_url = DEFAULT_STRIPE_CONFIG.customer_portal_url;
  if (typeof src.customer_portal_url === "string") {
    const trimmedPortal = src.customer_portal_url.trim();
    if (trimmedPortal === "") {
      customer_portal_url = "";
    } else {
      try {
        const u = new URL(trimmedPortal);
        if (u.protocol === "https:") customer_portal_url = trimmedPortal;
      } catch {
        // keep default if malformed
      }
    }
  }

  return {
    currency,
    allow_promotion_codes: toBool(src.allow_promotion_codes, DEFAULT_STRIPE_CONFIG.allow_promotion_codes),
    automatic_tax: toBool(src.automatic_tax, DEFAULT_STRIPE_CONFIG.automatic_tax),
    invoice_creation: toBool(src.invoice_creation, DEFAULT_STRIPE_CONFIG.invoice_creation),
    phone_number_collection: toBool(src.phone_number_collection, DEFAULT_STRIPE_CONFIG.phone_number_collection),
    terms_of_service_consent: toBool(src.terms_of_service_consent, DEFAULT_STRIPE_CONFIG.terms_of_service_consent),
    billing_address_collection,
    payment_method_configuration,
    customer_portal_url,
  };
}

/**
 * Strict validator used by Admin PUT /api/settings/stripe-config.
 */
export function validateStripeConfig(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ok: false, error: "Invalid Stripe configuration payload." };
  }

  const currency = String(input.currency ?? DEFAULT_STRIPE_CONFIG.currency)
    .trim()
    .toLowerCase();
  if (!/^[a-z]{3}$/.test(currency)) {
    return { ok: false, error: "Currency must be a valid 3-letter ISO code (e.g. gbp, usd, eur)." };
  }

  const billingAddr = String(input.billing_address_collection ?? "").trim().toLowerCase();
  if (!BILLING_ADDRESS_OPTIONS.includes(billingAddr)) {
    return { ok: false, error: "Billing address collection must be blank, 'auto', or 'required'." };
  }

  const pmc = String(input.payment_method_configuration ?? "").trim();
  if (pmc && !/^pmc_[A-Za-z0-9_]+$/.test(pmc)) {
    return {
      ok: false,
      error: "Payment Method Configuration ID must be empty or start with 'pmc_' (e.g. pmc_1Abc...).",
    };
  }

  const portalUrl =
    input.customer_portal_url !== undefined
      ? String(input.customer_portal_url).trim()
      : DEFAULT_STRIPE_CONFIG.customer_portal_url;
  if (portalUrl) {
    try {
      const parsed = new URL(portalUrl);
      if (parsed.protocol !== "https:") {
        return { ok: false, error: "Customer Portal URL must start with https://" };
      }
    } catch {
      return { ok: false, error: "Customer Portal URL must be a valid https:// URL or left blank." };
    }
  }

  return {
    ok: true,
    config: normalizeStripeConfig({
      ...input,
      currency,
      billing_address_collection: billingAddr,
      payment_method_configuration: pmc,
      customer_portal_url: portalUrl,
    }),
  };
}

/**
 * Loads Stripe config from `configurations.stripe_config` with a 60s TTL cache.
 * Falls back to DEFAULT_STRIPE_CONFIG safely if column/row is unset or DB fails.
 */
export async function getStripeConfig(dbPool = pool) {
  if (cachedConfig && Date.now() - cachedAt < CACHE_TTL_MS) {
    return cachedConfig;
  }
  try {
    const { rows } = await dbPool.query(
      "SELECT stripe_config FROM configurations WHERE id = 1 LIMIT 1"
    );
    const raw = rows[0]?.stripe_config || null;
    const normalized = normalizeStripeConfig(raw);
    cachedConfig = normalized;
    cachedAt = Date.now();
    return normalized;
  } catch (err) {
    console.warn("⚠️ Failed to load stripe_config, using defaults:", err.message);
    return normalizeStripeConfig(null);
  }
}

/**
 * Maps stored Admin Stripe config into optional `stripe.checkout.sessions.create` parameters.
 * Omitting unset features ensures Stripe Dashboard never hits unconfigured prerequisites.
 */
export function buildStripeSessionOptions(cfg = DEFAULT_STRIPE_CONFIG) {
  const options = {
    allow_promotion_codes: Boolean(cfg.allow_promotion_codes),
  };

  if (cfg.payment_method_configuration) {
    options.payment_method_configuration = cfg.payment_method_configuration;
  }
  if (cfg.automatic_tax) {
    options.automatic_tax = { enabled: true };
  }
  if (cfg.invoice_creation) {
    options.invoice_creation = { enabled: true };
  }
  if (cfg.phone_number_collection) {
    options.phone_number_collection = { enabled: true };
  }
  if (cfg.terms_of_service_consent) {
    options.consent_collection = { terms_of_service: "required" };
  }
  if (cfg.billing_address_collection === "required" || cfg.billing_address_collection === "auto") {
    options.billing_address_collection = cfg.billing_address_collection;
  }

  return options;
}

