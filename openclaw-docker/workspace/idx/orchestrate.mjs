// Week 9: multi-agent orchestrator (handbook: "Orchestrator Logic").
//   node orchestrate.mjs <userId> '<message>'
// Reads one message, decides which agent should answer it (classifyIntent), runs that
// agent - or two agents at once for "mixed" questions - and returns one combined answer.
//
// The five agents are the tools built in Weeks 3-8:
//   propertySearchAgent  -> Week 2 parser + Week 3 searchActiveListings (rets_property)
//   marketStatsAgent     -> Week 5 market_stats.py (california_sold)
//   recommendationAgent  -> Week 7 recommend.py (uses the session's last search results)
//   ragAgent             -> Week 8 rag.py
//   emailDraftAgent      -> drafts an email (listings or the weekly market report); it is only
//                           sent after the user replies "send it" (Week 11, email.mjs)
//
// Week 11 safety guardrails (guardrails.mjs) are checked before any agent runs:
//   bulk export requests are refused, emails need explicit approval, secrets are redacted.
//
// Changes from the handbook:
//   - classifyIntent uses keyword rules instead of an AI call, so routing costs no Gemini requests
//   - the city is matched against the real city names in the database (the Week 2 parser
//     would read "Pasadena and tell me whether prices are rising" as the city)
//   - the switch has an "email" case for emailDraftAgent (listed in the handbook's registry),
//     plus Week 11's "approve", "cancel" and "blocked" cases
import { execFile } from "node:child_process";
import path from "node:path";
import { promisify } from "node:util";

import { parsePropertyQuery } from "./parse-query.mjs";
import { searchActiveListings } from "./queries.mjs";
import { getSession, updateSession } from "./sessions.mjs";
import { query, closePool } from "./db.mjs";
import { queueDraft, approveAndSend, cancelDraft } from "./email.mjs";
import { isBulkExportRequest, EXPORT_REFUSAL, redact } from "./guardrails.mjs";

const HERE = path.dirname(new URL(import.meta.url).pathname);
const run = promisify(execFile);

// ---------- helpers ----------

// Runs one of the Python agents and returns what it printed.
async function runPython(script, args) {
  try {
    const { stdout } = await run("python3", [script, ...args], { cwd: HERE, timeout: 180_000 });
    return stdout.trim();
  } catch (err) {
    return (err.stdout || "").trim() || `${script} failed: ${err.message.split("\n")[0]}`;
  }
}

// Every city name in the database, longest first ("Los Angeles" before "Angeles").
let cityCache = null;
async function knownCities() {
  if (!cityCache) {
    const rows = await query(
      `SELECT DISTINCT L_City AS c FROM rets_property WHERE L_City IS NOT NULL AND L_City <> ''
       UNION SELECT DISTINCT City FROM california_sold WHERE City IS NOT NULL AND City <> ''`);
    cityCache = rows.map(r => r.c).sort((a, b) => b.length - a.length);
  }
  return cityCache;
}

// Finds a city in the message. A city counts if it is written with a capital letter
// ("Irvine"), or comes right after in/for/near/around/about/of ("homes in irvine").
// That stops ordinary words that are also small California towns ("cool", "likely")
// from being read as cities.
export async function findCity(text) {
  for (const city of await knownCities()) {
    const name = city.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (new RegExp(`\\b${name}\\b`).test(text)) return city;
    if (new RegExp(`\\b(in|for|near|around|about|of)\\s+${name}\\b`, "i").test(text)) return city;
  }
  return null;
}

// "the first one", "the 3rd one", "#2" -> 0, 2, 1 (position in the last results)
function pickPosition(text) {
  const words = { first: 0, second: 1, third: 2, fourth: 3, fifth: 4, "1st": 0, "2nd": 1, "3rd": 2, "4th": 3, "5th": 4 };
  const w = text.toLowerCase().match(/\b(first|second|third|fourth|fifth|1st|2nd|3rd|4th|5th)\b/);
  if (w) return words[w[1]];
  const n = text.match(/#\s*([1-5])\b|\bnumber\s+([1-5])\b/i);
  if (n) return Number(n[1] || n[2]) - 1;
  if (/\blast one\b/i.test(text)) return -1;
  return 0;
}

const money = n => (n == null ? "?" : "$" + Number(n).toLocaleString("en-US"));

// ---------- 1. classifyIntent ----------
// Returns "search" | "market" | "recommend" | "knowledge" | "email" | "mixed" | "unknown",
// or Week 11's "blocked" (bulk export), "approve" ("send it") and "cancel"
export async function classifyIntent(text) {
  const t = text.toLowerCase();

  // Week 11 guardrails come first
  if (isBulkExportRequest(text)) return "blocked";
  // Approval only counts when it is the whole message ("send it"), never part of a longer one.
  if (/^\s*(yes[,!.]?\s*)?(please\s+)?(send( it| the email| email)?|approve( it)?|confirm|go ahead and send( it)?)\s*(please)?[.!]*\s*$/i.test(text)) return "approve";
  if (/^\s*(cancel|discard|don'?t send( it)?|do not send( it)?|delete (the )?draft)\b[^]{0,20}$/i.test(text)) return "cancel";

  const city = await findCity(text);

  const wantsEmail = /\b(e-?mail|draft)\b/.test(t) || /\b(market|weekly) report\b/.test(t);
  const wantsRecommend =
    /\b(similar|recommend\w*|comparable to)\b/.test(t) ||
    /\blike (the |that |this |it\b|#|mls|number )/.test(t) ||
    /\b(homes|houses|ones|more|condos|listings) like\b/.test(t);
  const wantsSearch =
    /\b(find|show me|looking for|search|listings?|for sale|available|affordable|cheap\w*|budget)\b/.test(t) ||
    /\bunder \$?\d/.test(t) || /\d+[\s-]*(bed|bd|br|bath)/.test(t) ||
    (/\b(homes?|houses?|condos?|townhomes?|townhouses?|propert(y|ies))\b/.test(t) && !/\b(sold|sales)\b/.test(t));
  const marketWords =
    /\b(market|trends?|trending|rising|falling|going (up|down)|appreciat\w*|increas\w*|decreas\w*|average|median|price per (sq|square)\w*|sold|sales|days on market|list[- ]to[- ]close|sale[- ]to[- ]list|hot|cooling|buyer'?s|seller'?s)\b/.test(t);
  const wantsMarket = (marketWords && city) || (/\b(top|most|busiest)\b/.test(t) && /\bcit(y|ies)\b/.test(t));
  const wantsKnowledge =
    /\b(what (does|do) .+ mean|meaning of|define|definition|explain|stand for)\b/.test(t) ||
    /^(what|which|how) (is|are) (a|an|the)? ?[\w -]*\b(ratio|column|field|table|term|dom)\b/.test(t) ||
    /\b(column|columns|field|fields|schema|table)\b/.test(t);

  if (wantsEmail) return "email";
  if (wantsRecommend) return "recommend";
  if (wantsSearch && wantsMarket) return "mixed";
  if (wantsKnowledge && !city) return "knowledge";
  if (wantsMarket) return "market";
  if (wantsSearch) return "search";
  if (wantsKnowledge) return "knowledge";
  return "unknown";
}

// ---------- 2. the five agents ----------

export async function propertySearchAgent(text, userId) {
  const filters = await parsePropertyQuery(text);
  filters.city = await findCity(text);              // the real city name, not the parser's guess
  if (!filters.city) {
    return { response: "Which city are you looking in? For example: 'homes in Irvine under $1.5M'." };
  }
  const rows = await searchActiveListings(filters, 1, 10);
  const seen = new Set();
  const listings = rows.filter(r => !seen.has(r.L_ListingID) && seen.add(r.L_ListingID)).slice(0, 5);
  updateSession(userId, {
    city: filters.city,
    lastResults: listings.map(l => ({
      id: l.L_ListingID, mls: l.L_DisplayId, address: l.L_Address, city: l.L_City,
      price: l.price, beds: l.beds, baths: l.baths, sqft: l.sqft, dom: l.DaysOnMarket,
    })),
  });
  const shown = Object.entries(filters).filter(([, v]) => v != null).map(([k, v]) => `${k}=${v}`).join(", ");
  return {
    listings,
    response: listings.length
      ? `Searched active listings with ${shown}, cheapest first.`
      : `No active listings match ${shown}. Try a higher budget or fewer filters.`,
  };
}

export async function marketStatsAgent(text) {
  const t = text.toLowerCase();
  if ((/\b(top|most|busiest)\b/.test(t) && /\bcit(y|ies)\b/.test(t))) {
    return { response: await runPython("market_stats.py", ["top"]) };
  }
  const city = await findCity(text);
  if (!city) return { response: "Which city? For example: 'How is the Irvine market?'" };
  const trend = /\b(trends?|trending|rising|falling|going (up|down)|over time|monthly|appreciat\w*|increas\w*|decreas\w*)\b/.test(t);
  return { response: await runPython("market_stats.py", [trend ? "trend" : "summary", city]) };
}

export async function recommendationAgent(listing) {
  if (!listing) {
    return { response: "Search for homes first (e.g. '3-bed homes in Irvine under $1.5M'), then say 'show me homes like the first one'." };
  }
  return { response: await runPython("recommend.py", [String(listing.mls || listing.id)]) };
}

export async function ragAgent(text) {
  return { response: await runPython("rag.py", ["ask", text]) };
}

// Week 11: drafts the email and shows a preview. Nothing is sent until the user replies "send it".
export async function emailDraftAgent(text, userId) {
  const s = getSession(userId);
  const to = text.match(/[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}/i)?.[0] || null;   // recipient typed in the message

  // Weekly market report (california_sold)
  if (/\breport\b/i.test(text)) {
    const city = (await findCity(text)) || s.city;
    if (!city) return { response: "Which city should the market report cover? For example: 'email me the weekly market report for Irvine'." };
    const out = await runPython("market_report.py", [city, "--json"]);
    let report;
    try { report = JSON.parse(out); } catch { return { response: out }; }
    if (report.error) return { response: report.error };
    const preview = report.text.split("\n").slice(2).join("\n");   // the subject is already shown above it
    return { response: await queueDraft(userId, to, report.subject, report.html, preview) };
  }

  // Listing summary from the last search
  const homes = s.lastResults || [];
  if (homes.length === 0) {
    return { response: "There are no listings to put in an email yet. Search first, e.g. 'homes in Pasadena under $1.2M'." };
  }
  const city = homes[0].city || s.city || "your area";
  const lines = homes.map((h, i) =>
    `${i + 1}. ${h.address || "(address not listed)"}, ${h.city || city} - ${money(h.price)}` +
    (h.beds != null ? `, ${h.beds} bd / ${h.baths ?? "?"} ba` : "") +
    (h.sqft != null ? `, ${Number(h.sqft).toLocaleString("en-US")} sq ft` : "") +
    (h.mls ? ` (MLS# ${h.mls})` : ""));
  const subject = `${homes.length} home${homes.length === 1 ? "" : "s"} for sale in ${city}`;
  const bodyText = [
    "Hi,",
    "",
    `Here ${homes.length === 1 ? "is 1 active listing" : `are ${homes.length} active listings`} in ${city} that fit what you're looking for:`,
    "",
    ...lines,
    "",
    "Let me know if you'd like more details or to schedule a showing.",
  ].join("\n");
  const esc = x => x.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const html = `<div style="font-family:Arial,sans-serif;">${esc(bodyText).replace(/\n/g, "<br>")}</div>`;
  return { response: await queueDraft(userId, to, subject, html, bodyText) };
}

// ---------- 3. combine "mixed" answers (handbook: formatCombinedResponse) ----------
export function formatCombinedResponse(listings, stats) {
  return {
    listings: listings.listings || [],
    response: [listings.response, stats.response].filter(Boolean).join("\n\n"),
  };
}

// ---------- 4. orchestrate (handbook) ----------
export async function orchestrate(text, userId) {
  const intent = await classifyIntent(text);
  let result;
  switch (intent) {
    case "search":
      result = await propertySearchAgent(text, userId);
      break;
    case "market":
      result = await marketStatsAgent(text);
      break;
    case "recommend": {
      const session = getSession(userId);
      const results = session.lastResults || [];
      const mls = text.match(/(?:mls\s*#?|#)\s*([A-Z]{0,3}\d{5,})\b/i);   // an MLS number typed in the message
      const pos = pickPosition(text);
      if (!mls && results.length > 0 && !results.at(pos)) {
        result = { response: `Your last search only had ${results.length} result(s). Try 'homes like the first one'.` };
      } else {
        result = await recommendationAgent(mls ? { mls: mls[1] } : results.at(pos));
      }
      break;
    }
    case "knowledge":
      result = await ragAgent(text);
      break;
    case "email":
      result = await emailDraftAgent(text, userId);
      break;
    case "approve":
      result = { response: await approveAndSend(userId) };
      break;
    case "cancel":
      result = { response: cancelDraft(userId) };
      break;
    case "blocked":
      result = { response: EXPORT_REFUSAL };
      break;
    case "mixed": {
      const [listings, stats] = await Promise.all([
        propertySearchAgent(text, userId),
        marketStatsAgent(text),
      ]);
      result = formatCombinedResponse(listings, stats);
      break;
    }
    default:
      result = { response: "I'm not sure how to help with that. Try asking about properties or market trends." };
  }
  return { intent, ...result };
}

// ---------- plain-text output for Terminal (WhatsApp formatting comes in Week 10) ----------
export function formatAsText(result) {
  const parts = [];
  if (result.response && result.listings?.length) parts.push(result.response.split("\n\n")[0]);
  (result.listings || []).forEach((l, i) => {
    parts.push(`${i + 1}. ${l.L_Address || "(address not listed)"}, ${l.L_City}\n` +
      `   ${money(l.price)} | ${l.beds ?? "?"} bd / ${l.baths ?? "?"} ba | ` +
      `${l.sqft != null ? Number(l.sqft).toLocaleString("en-US") : "?"} sq ft | ` +
      `${l.DaysOnMarket ?? "?"} days on market | MLS# ${l.L_DisplayId}`);
  });
  const rest = result.listings?.length ? result.response.split("\n\n").slice(1).join("\n\n") : result.response;
  if (rest) parts.push(rest);
  return parts.join("\n\n");
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [userId, ...words] = process.argv.slice(2);
  const message = words.join(" ").trim();
  try {
    if (!userId || !message) {
      console.log("Usage: node orchestrate.mjs <userId> '<message>'");
    } else {
      const result = await orchestrate(message, userId);
      console.log(`[intent: ${result.intent}]\n`);
      console.log(formatAsText(result));
    }
  } catch (err) {
    console.error("Orchestration error: " + redact(err.message));
    process.exitCode = 1;
  } finally {
    await closePool();
  }
}
