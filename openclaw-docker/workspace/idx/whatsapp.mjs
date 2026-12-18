// Week 10: WhatsApp communication layer (handbook: "Message Handler").
//   node whatsapp.mjs <userId> '<message>'
// Every WhatsApp message goes: WhatsApp -> OpenClaw channel -> onWhatsAppMessage()
//   -> orchestrate() (Week 9) -> agents -> formatForWhatsApp() -> back to WhatsApp.
//
// Changes from the handbook:
//   - OpenClaw's WhatsApp channel already shows "typing..." while the agent works,
//     so sendTypingIndicator has nothing to do
//   - formatForWhatsApp also keeps the text answer under the listings, so "mixed"
//     replies show the market trend too (the handbook version would drop it)
//   - tables (market trends, top cities) are sent in WhatsApp's monospace blocks so
//     the columns line up on a phone
import { orchestrate } from "./orchestrate.mjs";
import { closePool } from "./db.mjs";
import { redact } from "./guardrails.mjs";

// OpenClaw's WhatsApp channel shows "typing..." on its own while the agent works.
async function sendTypingIndicator(userId) {}

// Handbook: onWhatsAppMessage
export async function onWhatsAppMessage(message, userId) {
  // Typing indicator while processing
  await sendTypingIndicator(userId);

  try {
    const result = await orchestrate(message, userId);
    return formatForWhatsApp(result);
  } catch (err) {
    console.error("Orchestration error: " + redact(err?.stack || err));   // Week 11: never log secrets
    return "Sorry, I hit an issue. Please try again.";
  }
}

const FENCE = "`".repeat(3);   // WhatsApp monospace block marker (three backticks)
const num = n => (n == null ? "?" : Number(n).toLocaleString("en-US"));

// A block of lines with columns lined up by spaces (a table) -> WhatsApp monospace block.
function monospaceTables(text) {
  return text.split("\n\n").map(block => {
    const lines = block.split("\n");
    const tableLines = lines.filter(l => /\S {2,}\S/.test(l.trim()));
    return tableLines.length >= 2 ? FENCE + "\n" + block + "\n" + FENCE : block;
  }).join("\n\n");
}

// Handbook: formatForWhatsApp
export function formatForWhatsApp(result) {
  if (result.listings?.length) {
    const cards = result.listings.slice(0, 5).map(l =>
      `🏠 *${l.L_Address || "Address not listed"}, ${l.L_City}*\n` +
      `💰 $${num(l.price)} | 🛏 ${num(l.beds)}bd/${num(l.baths)}ba | 📐 ${num(l.sqft)} sqft\n` +
      `📅 ${num(l.DaysOnMarket)} days on market | MLS# ${l.L_DisplayId}` +
      (l.match != null ? `\n✨ ${Math.round(l.match * 100)}% match: _${l.snippet}_` : "")   // semantic search results
    ).join("\n\n");
    const [lead, ...more] = (result.response || "").split("\n\n");
    const header = lead ? `🔎 ${lead}\n\n` : "";                       // e.g. "Updated your last search with ..."
    const rest = more.join("\n\n");                                     // e.g. the market trend in a "mixed" answer
    return header + cards + (rest ? `\n\n${monospaceTables(rest)}` : "");
  }
  return result.response ? monospaceTables(result.response) : "No results found.";
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [userId, ...words] = process.argv.slice(2);
  const message = words.join(" ").trim();
  if (!userId || !message) {
    console.log("Usage: node whatsapp.mjs <userId> '<message>'");
  } else {
    console.log(await onWhatsAppMessage(message, userId));
  }
  await closePool();
}
