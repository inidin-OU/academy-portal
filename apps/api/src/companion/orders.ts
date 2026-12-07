/**
 * Courses on request from the companion (ADR 0148). Pro pays in course points (or with money at its
 * discount when they don't reach), the platform's own learners without Pro buy a single course; the paid order starts the person's course run in the
 * factory (ADR 0147), whose news comes back as notices in the person's vault. A run that fails or
 * is cancelled gives the points or the money back. Members of an organisation order at it, which
 * pays and may limit how many a person orders a month (ADR 0166). Prices, points and Pro's discount
 * are kept under Admin console → Pricing (ADR 0227). Features (read aloud, audio version) come with
 * the course or later and are paid the same way (ADR 0437); points can't be bought.
 *
 * The parts live in orders/: prices and points, the offer, the order views, placing an order, the
 * Stripe events, and the way to the factory and back.
 */
export { balanceOf, coursePricing, grantMonth, spendPoints } from "./orders/points.js";
export { offerFor } from "./orders/offer.js";
export { ordersOf, withOrderSteps } from "./orders/views.js";
export { placeOrder } from "./orders/place.js";
export { applyCompanionEvent } from "./orders/stripe-events.js";
export { briefOf, onOrderJobChanged, startOrder, startPaidOrders } from "./orders/factory.js";
export type { OrderDeps } from "./orders/factory.js";
