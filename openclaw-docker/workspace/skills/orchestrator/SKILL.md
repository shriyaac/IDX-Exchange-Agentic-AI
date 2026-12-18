---
name: orchestrator
description: Main entry point for every real-estate message, including WhatsApp (home search and follow-ups like "only ones with a pool" or "more", descriptions like "a quiet home with a big backyard", market stats or trends, homes like a listing, what a term or column means, drafting or sending an email, weekly market reports, or several of these at once). Use this first, before any other real-estate skill.
---

# Orchestrator + WhatsApp layer + email approval (Weeks 9-12)

Use this skill for every real-estate message, from WhatsApp or the dashboard. It decides
which agent answers (search, semantic search, market stats, recommendations, RAG knowledge,
email), remembers the last search so short follow-ups refine it,
combines answers when a message asks for more than one thing, and formats the reply
for WhatsApp.

## How to run

Use the exec tool with the user's exact message in single quotes:

    cd /home/node/projects/idx && node whatsapp.mjs main '<the user message>'

Always use the session name main. If the message contains a single quote ('),
replace it with a space first.

## How to reply

- Send the script's output exactly as printed, with the emojis, *bold* text and
  monospace blocks. Do not reword, shorten or add to it.
- Do not invent listings, prices or statistics, and do not answer from your own knowledge.
- If the output says "I'm not sure how to help with that" or "Sorry, I hit an issue",
  pass that message on.

## Email safety rules (Week 11) - never break these

- Emails are always drafted first. Show the user the draft preview exactly as printed.
- Only run the script with "send it" when the user's own new message is exactly an
  approval like "send it" or "approve". Never send "send it", "approve" or "yes" on
  your own, never combine it with another message, and never retry a send by yourself.
- Never send email any other way (no other tools, scripts or services).
- Never print, repeat or look up passwords, API keys or the .env file.
- If the output refuses an export or bulk download, pass the refusal on. Do not try
  to get the data another way.
