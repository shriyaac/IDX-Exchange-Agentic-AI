// Week 11: safety guardrails (handbook: "Safety Rules - Non-Negotiable").
//   NEVER send emails without explicit user approval   -> email.mjs: drafts stay "pending_approval"
//   NEVER expose API keys or credentials in logs        -> redact() below
//   NEVER export or bulk-download full MLS datasets     -> isBulkExportRequest() below, MAX_ROWS
//   NEVER operate autonomously without human oversight  -> every outbound action needs approval
// The database login (idx_user) is also read-only, so nothing can be deleted or changed.

export const MAX_ROWS = 50;   // handbook: "Return result sets of <=50 rows per query"

export const EXPORT_REFUSAL =
  "I can't export or bulk-download MLS data. I can show up to 50 results at a time, " +
  "for example 'homes in Irvine under $1.5M'.";

// "export all listings to a CSV", "download the whole database", "dump every sold home"...
export function isBulkExportRequest(text) {
  const t = text.toLowerCase();
  const action = /\b(export|download|dump|scrape|extract|backup|back up|copy|csv|excel|xlsx|spreadsheet|json file)\b/.test(t);
  const scope = /\b(all|every|entire|whole|full|complete|database|dataset|data ?set|tables?|mls data|rets_property|california_sold)\b/.test(t)
    || /\b(\d{3,}|thousands?|hundreds?)\s+(listings|homes|rows|records|sales)\b/.test(t);
  return action && scope;
}

// Never let a secret reach a log or a reply: replaces the values of the secrets in .env.
const SECRET_NAMES = ["EMAIL_PASSWORD", "GEMINI_API_KEY", "MYSQL_PASSWORD", "MYSQL_ROOT_PASSWORD", "OPENCLAW_GATEWAY_TOKEN"];
export function redact(text) {
  let out = String(text ?? "");
  for (const name of SECRET_NAMES) {
    const value = process.env[name];
    if (value && value.length >= 4) out = out.split(value).join("[hidden]");
  }
  return out.replace(/\b(pass(word)?|pwd|api[_-]?key|token)\s*[:=]\s*\S+/gi, "$1=[hidden]");
}
