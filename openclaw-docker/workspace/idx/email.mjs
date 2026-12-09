// Week 11: email tool with approval gate (handbook: "Email Tool (with Approval Gate)").
// STEP 1 draftEmail():         builds the email and saves it as "pending_approval". Nothing is sent.
// STEP 2 approveAndSend():     only when the user explicitly replies "send it". Then sendApprovedEmail().
//
// Changes from the handbook:
//   - sendApprovedEmail() refuses any draft that is not marked "approved", so no code path can
//     send a draft that skipped the approval step
//   - the pending draft is saved in the user's session, and expires after 30 minutes
//   - one recipient only, and it must look like an email address; default is your own (EMAIL_USER)
//   - errors are passed through redact() so a password can never show up in a log or reply
import nodemailer from "nodemailer";

import { getSession, updateSession } from "./sessions.mjs";
import { redact } from "./guardrails.mjs";

const DRAFT_LIFETIME_MS = 30 * 60 * 1000;

let transporter = null;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      service: "gmail",
      auth: { user: process.env.EMAIL_USER, pass: process.env.EMAIL_PASSWORD },
    });
  }
  return transporter;
}
// Used only by the guardrail tests, so they never send a real email.
export function setTransporterForTests(fake) { transporter = fake; }

export function isEmailAddress(s) {
  return /^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(s || "");
}

// STEP 1: Draft - never send without approval (handbook)
export async function draftEmail(to, subject, body) {
  return { draft: { to, subject, body }, status: "pending_approval" };
}

// STEP 2: Send only after explicit human confirmation (handbook)
export async function sendApprovedEmail(draft) {
  if (draft?.status !== "approved") {
    throw new Error("Blocked: this email has not been approved, so it was not sent.");
  }
  await getTransporter().sendMail({
    from: process.env.EMAIL_USER,
    to: draft.to,
    subject: draft.subject,
    html: draft.body,
  });
}

// Saves a draft for this user and returns the preview message shown before anything is sent.
export async function queueDraft(userId, to, subject, html, previewText) {
  const recipient = to || process.env.EMAIL_USER;
  if (!isEmailAddress(recipient)) {
    return "I need one valid email address to draft this, e.g. 'email this report to name@example.com'. " +
      "(EMAIL_USER in .env is used when you don't give one.)";
  }
  const { draft, status } = await draftEmail(recipient, subject, html);
  updateSession(userId, { pendingEmail: { ...draft, status, preview: previewText, createdAt: Date.now() } });
  return [
    "📧 *Email draft - not sent*",
    `To: ${recipient}`,
    `Subject: ${subject}`,
    "",
    previewText,
    "",
    "Reply *send it* to send this email, or *cancel* to discard it.",
  ].join("\n");
}

// Runs only when the user's whole message is an explicit "send it".
export async function approveAndSend(userId) {
  const pending = getSession(userId).pendingEmail;
  if (!pending || pending.status !== "pending_approval") {
    return "There's no email draft waiting for approval. Ask me to draft one first.";
  }
  if (Date.now() - (pending.createdAt || 0) > DRAFT_LIFETIME_MS) {
    updateSession(userId, { pendingEmail: null });
    return "That draft is more than 30 minutes old, so I discarded it. Ask me to draft it again.";
  }
  try {
    await sendApprovedEmail({ ...pending, status: "approved" });
    updateSession(userId, { pendingEmail: null });
    return `✅ Sent "${pending.subject}" to ${pending.to}.`;
  } catch (err) {
    const why = redact(err.message).trim().replace(/[.\s]*$/, ".");
    return `Sending failed: ${why} The draft is still saved; reply 'send it' to try again.`;
  }
}

export function cancelDraft(userId) {
  const pending = getSession(userId).pendingEmail;
  updateSession(userId, { pendingEmail: null });
  return pending ? "Okay, the draft was discarded. Nothing was sent." : "There's no email draft to cancel.";
}

// Quick manual test with your real Gmail settings: node email.mjs test
// Sends one short email to yourself (EMAIL_USER), after you type "yes".
if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === "test") {
  const readline = await import("node:readline/promises");
  const me = process.env.EMAIL_USER;
  if (!isEmailAddress(me) || !process.env.EMAIL_PASSWORD) {
    console.log("EMAIL_USER and EMAIL_PASSWORD are not set in .env (then restart: docker compose up -d).");
    process.exit(1);
  }
  const { draft, status } = await draftEmail(me, "IDX agent test email", "<p>Hello from the IDX agent (Week 11 test).</p>");
  console.log(`Draft to ${draft.to}, subject "${draft.subject}", status: ${status}`);
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await rl.question("Type yes to send it: ")).trim().toLowerCase();
  rl.close();
  if (answer !== "yes") {
    console.log("Not sent.");
  } else {
    try {
      await sendApprovedEmail({ ...draft, status: "approved" });
      console.log(`Sent. Check the inbox of ${me}.`);
    } catch (err) {
      console.log("Sending failed: " + redact(err.message));
    }
  }
}
