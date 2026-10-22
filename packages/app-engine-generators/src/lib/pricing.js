// Ported from stoneos/tools/lib/pricing.mjs: keep both in step until new-app.mjs runs on this collection.
/**
 * The price of an app as its suite catalog states it (§5 of the suite document, copied to the
 * progress manifest as `price`), turned into what definition.js can carry. The platform's app
 * pricing only knows `free` and `one_time` with an amount, while the catalog says "included in the
 * suite", "free for …" or charges per unit ("Paga por vehículo activo"). definition.js therefore
 * keeps `model: 'free'` and carries the catalog wording (`terms`) and its `basis`; every price that
 * charges something is reported, because its amount and its Monetization plan are the founder's.
 */
export const PRICING_BASES = {
  included: 'included',
  free: 'free',
  paid: 'paid',
};

const PLATFORM_MODEL = 'free';
const INCLUDED_PATTERN = /^incluid[ao]s?\b/i;
const FREE_PATTERN = /^(gratuit[ao]s?|gratis)\b/i;
// Something is charged besides the suite: sold alone, metered, a commission, interest or a higher plan.
const CHARGE_PATTERN = /suelt[ao]s?|medid[ao]s?|se miden|comisi[oó]n|inter[eé]s|plan superior|\bpaga\b|\bpago\b/i;

function basisOf(terms) {
  if (INCLUDED_PATTERN.test(terms)) {
    return PRICING_BASES.included;
  }
  if (FREE_PATTERN.test(terms)) {
    return PRICING_BASES.free;
  }
  return PRICING_BASES.paid;
}

/** `{ model, basis, terms }` for definition.js, or null when the catalog gives no price. */
export function pricingFromCatalog(price) {
  const terms = typeof price === 'string' ? price.replace(/\s+/g, ' ').trim() : '';
  if (!terms) {
    return null;
  }

  return { model: PLATFORM_MODEL, basis: basisOf(terms), terms };
}

/** Whether the catalog price charges for something the platform cannot price yet. */
export function pricingCharges(pricing) {
  if (!pricing) {
    return false;
  }
  return pricing.basis === PRICING_BASES.paid || CHARGE_PATTERN.test(pricing.terms);
}
