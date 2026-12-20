import "server-only";
import Stripe from "stripe";
import { required } from "./env";

export const stripe = new Stripe(required("STRIPE_SECRET_KEY"), { timeout: 10_000, maxNetworkRetries: 2 });

// Prices live in Stripe; the client picks a plan name, never an amount.
export const PRICES: Record<string, string> = { pro_monthly: "price_1Pro0Monthly", pro_yearly: "price_1Pro0Yearly" };
export const WEBHOOK_SECRET = required("STRIPE_WEBHOOK_SECRET");
