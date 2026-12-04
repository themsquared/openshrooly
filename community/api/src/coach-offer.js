/**
 * Holiday 2026 offer: 25% off Grow Coach with the promotion code HOLIDAY25.
 * The discount itself lives in Stripe (a 25% coupon on the Grow Coach product, a promotion code that
 * expires at the same moment). This file only decides whether the /coach page may mention it, so the
 * line disappears by itself after the end date. Base prices never change.
 *
 * The coupon repeats for 3 months: a monthly plan gets its first 3 payments at 25% off, a yearly plan
 * gets its first (and only inside that window) payment at 25% off, then both go back to list price.
 */

export const HOLIDAY_OFFER = Object.freeze({
  id: "holiday-2026",
  code: "HOLIDAY25",
  percent_off: 25,
  months: 3,
  /** Dec 31 2026, 11:59:59 PM Pacific (PST, UTC-8). Matches the Stripe coupon and promotion code expiry. */
  ends_at: "2027-01-01T07:59:59Z",
  ends_label: "Dec 31",
});

/** The offer while it is running, otherwise null. COACH_OFFER_OFF=1 hides it early without a deploy of code. */
export function coachOffer(env = {}, now = Date.now()) {
  if (String(env.COACH_OFFER_OFF || "") === "1") return null;
  if (!Number.isFinite(now) || now > Date.parse(HOLIDAY_OFFER.ends_at)) return null;
  return {
    code: HOLIDAY_OFFER.code,
    percent_off: HOLIDAY_OFFER.percent_off,
    months: HOLIDAY_OFFER.months,
    ends_at: HOLIDAY_OFFER.ends_at,
    ends_label: HOLIDAY_OFFER.ends_label,
  };
}
