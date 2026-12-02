---
name: orchestrator
description: Main entry point for every real-estate message (home search, market stats or trends, homes like a listing, what a term or column means, drafting an email, or several of these at once). Use this first, before any other real-estate skill.
---

# Orchestrator (Week 9)

Use this skill for every real-estate message. It decides which agent answers
(search, market stats, recommendations, RAG knowledge, email draft) and combines
answers when a message asks for more than one thing, for example
"Find me affordable homes in Pasadena and tell me whether prices are rising."

## How to run

Use the exec tool with the user's exact message in single quotes:

    cd /home/node/projects/idx && node orchestrate.mjs main '<the user message>'

Always use the session name main. If the message contains a single quote ('),
replace it with a space first.

## How to reply

- Reply with the script's output exactly as printed: listings, numbers, trends, drafts.
  Leave out the first line that shows [intent: ...].
- Do not invent listings, prices or statistics, and do not answer from your own knowledge.
- If the output says "I'm not sure how to help with that", pass that message on.
- Emails are drafts only. Never say an email was sent.
