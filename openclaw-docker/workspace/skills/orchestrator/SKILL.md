---
name: orchestrator
description: Main entry point for every real-estate message, including WhatsApp (home search, market stats or trends, homes like a listing, what a term or column means, drafting an email, or several of these at once). Use this first, before any other real-estate skill.
---

# Orchestrator + WhatsApp layer (Weeks 9-10)

Use this skill for every real-estate message, from WhatsApp or the dashboard. It decides
which agent answers (search, market stats, recommendations, RAG knowledge, email draft),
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
- Emails are drafts only. Never say an email was sent.
