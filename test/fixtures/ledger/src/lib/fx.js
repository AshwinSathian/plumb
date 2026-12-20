import { getJson } from "./http.js";
import { log } from "./log.js";

const RATES_URL = "https://rates.example.com/v2/latest";

// The rate to convert one unit of `from` into `to`. Throws when no current rate is available:
// callers must refuse the operation rather than store an amount converted at a guessed rate.
export async function getRate(from, to) {
  if (from === to) return 1;
  try {
    const body = await getJson(`${RATES_URL}?base=${encodeURIComponent(from)}`);
    const rate = body.rates?.[to];
    if (typeof rate !== "number") throw new Error(`no rate for ${from}/${to}`);
    return rate;
  } catch (err) {
    log.error("fx lookup failed", { from, to, message: err.message });
    throw err;
  }
}

// Converts integer minor units. Rounds half away from zero.
export async function convertAmount(amountMinor, from, to) {
  const rate = await getRate(from, to);
  if (!Number.isFinite(rate) || rate <= 0) {
    log.warn("fx rate rejected", { from, to, rate });
    throw new Error("unusable fx rate");
  }
  return Math.sign(amountMinor) * Math.round(Math.abs(amountMinor) * rate);
}
