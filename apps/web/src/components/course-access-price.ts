/**
 * The price part of a course's access settings (`course-access.tsx`): the fields' starting values and whether the
 * price as entered can be saved and differs from the course's.
 */
import { currencies, type CourseSummary } from "@academy/contracts";

/** A currency a course can be priced in. */
export type Currency = (typeof currencies)[number];

/** The price field's starting text: the course's price as "12.50", or empty when free. */
export function initialAmount(course: CourseSummary): string {
  return course.priceCents !== null ? (course.priceCents / 100).toFixed(2) : "";
}

/** The currency field's start: the course's currency when it is one offered, else euro. */
export function initialCurrency(course: CourseSummary): Currency {
  return (currencies as readonly string[]).includes(course.currency) ? (course.currency as Currency) : "eur";
}

/**
 * Whether the price as entered can be saved (free, or at least 50 cents) and whether it differs from the
 * course's (free or paid, amount, currency).
 */
export function priceState(course: CourseSummary, paid: boolean, cents: number, currency: Currency) {
  const priceValid = !paid || (Number.isFinite(cents) && cents >= 50);
  const priceChanged =
    paid !== (course.priceCents !== null) || (paid && (cents !== course.priceCents || currency !== course.currency));
  return { priceValid, priceChanged };
}
