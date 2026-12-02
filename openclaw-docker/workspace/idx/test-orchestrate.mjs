// Week 9: test suite for the orchestrator (handbook deliverable: "a test suite
// demonstrating mixed-intent handling").
//   node test-orchestrate.mjs
// Part 1 checks that each message is routed to the right agent(s).
// Part 2 runs the handbook's mixed example for real and checks both halves came back.
// Uses no Gemini requests (routing is keyword rules; search and market stats only use the database).
import { classifyIntent, orchestrate } from "./orchestrate.mjs";
import { clearSession } from "./sessions.mjs";
import { closePool } from "./db.mjs";

const tests = [
  // search
  { q: "3-bed homes in Irvine under $1.5M",                                    want: "search" },
  { q: "Show me condos in San Diego with a pool",                              want: "search" },
  { q: "Find a single family home in Los Angeles under 900k",                  want: "search" },
  // market
  { q: "How is the Irvine market?",                                            want: "market" },
  { q: "Are prices rising in Malibu?",                                         want: "market" },
  { q: "What is the average close price in Pasadena?",                         want: "market" },
  { q: "Which cities have the most sales?",                                    want: "market" },
  // recommend
  { q: "Show me homes like the first one",                                     want: "recommend" },
  { q: "Anything similar to MLS# 1176489384?",                                 want: "recommend" },
  // knowledge (RAG)
  { q: "What does DOM mean?",                                                  want: "knowledge" },
  { q: "What is a list-to-close ratio?",                                       want: "knowledge" },
  { q: "Which column in rets_property holds the number of bedrooms?",          want: "knowledge" },
  // email
  { q: "Draft an email to my client with these listings",                      want: "email" },
  // mixed (search + market at the same time)
  { q: "Find me affordable homes in Pasadena and tell me whether prices are rising.", want: "mixed" },
  { q: "Show me 2 bed condos in Irvine and how the market is doing",           want: "mixed" },
  { q: "Homes for sale in Palm Springs, and is it a buyer's market?",          want: "mixed" },
  // not a real-estate request (handbook default message)
  { q: "hello there",                                                          want: "unknown" },
  { q: "Who won the 2024 Super Bowl?",                                         want: "unknown" },
];

let passed = 0;
console.log("Part 1: routing\n");
for (const [i, t] of tests.entries()) {
  const got = await classifyIntent(t.q);
  const ok = got === t.want;
  if (ok) passed++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${String(i + 1).padStart(2)}. [${got}${ok ? "" : `, expected ${t.want}`}] ${t.q}`);
}
console.log(`\n${passed} of ${tests.length} routing tests passed`);

console.log("\nPart 2: handbook mixed example, run for real\n");
const example = "Find me affordable homes in Pasadena and tell me whether prices are rising.";
const result = await orchestrate(example, "test-suite");
const hasListings = (result.listings || []).length > 0;
const hasTrend = /Monthly trend: Pasadena/.test(result.response || "");
console.log(`intent: ${result.intent}`);
console.log(`${hasListings ? "PASS" : "FAIL"}  propertySearchAgent returned ${(result.listings || []).length} Pasadena listing(s)`);
console.log(`${hasTrend ? "PASS" : "FAIL"}  marketStatsAgent returned the Pasadena price trend`);
clearSession("test-suite");
await closePool();
