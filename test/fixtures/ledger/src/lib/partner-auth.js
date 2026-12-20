import { readFileSync } from "node:fs";

let partnerKey;

// Partners call the transfers API with a short-lived RS256 token they sign themselves.
export async function verifyPartnerToken(token) {
  const { default: jwt } = await import("jsonwebtoken");
  partnerKey ||= readFileSync(process.env.PARTNER_KEY_FILE || "keys/partner.pub", "utf8");
  return jwt.verify(token, partnerKey, { algorithms: ["RS256"], issuer: "partners.ledger.example", maxAge: "5m" });
}
