# Reflection: what worked, what I would change

## What I built

Over 12 weeks I built a multi-agent real estate assistant on OpenClaw that I can text on
WhatsApp. It searches 55,212 active MLS listings, analyzes 98,552 sold transactions, finds homes
by description, recommends similar homes with a price check against recent sales, answers
questions about the data from indexed documents, and drafts emails that are only sent after I
approve them.

## What worked

**Running the agent in a Docker sandbox.** An AI agent can run commands, so I didn't want it
loose on my laptop. Running OpenClaw in Docker, as a non-root user with no special permissions,
with the database on an internal network and a read-only database login, meant a bad prompt
could not delete data or reach the rest of my computer. It took extra setup in Week 0, but it
made every later week safer to experiment in.

**Keyword routing instead of AI routing.** The handbook's orchestrator calls
`classifyIntent()` without saying how it works. I used keyword rules instead of asking the model,
which made routing instant, free, and testable: the routing test suite runs without any API
calls. It also let me fix routing mistakes precisely when a test failed.

**Testing on every layer.** Each major piece has a test suite that runs without the AI model:
12 query-parsing tests, 21 routing tests plus the handbook's mixed example and a multi-turn
conversation, and 21 safety guardrail tests. Because they don't use Gemini, I could run them as
often as I wanted.

**Guardrails in the code, not just the prompt.** The email approval gate is enforced in code:
`sendApprovedEmail()` refuses any draft that isn't marked approved, "send it" only counts when it
is the whole message, and drafts expire after 30 minutes. The prompt also tells the agent the
rules, but the code doesn't rely on the agent obeying them.

**Learning the real data.** The real tables had surprises the handbook didn't mention:
legacy column names (`L_Keyword2` is bedrooms), yes/no flags stored as `'1'`, duplicate listing
rows, sold records dated decades in the future, and zero-square-foot homes. Handling these made
the numbers trustworthy (see `SCHEMA_NOTES.md`).

## What was hard

**Free-tier rate limits.** The Gemini free tier allows about 20 chat requests a day per model and
5 a minute. Each WhatsApp message uses about 2, so a day of testing could run out, and some
WhatsApp replies took minutes while OpenClaw retried. Building embeddings also had to be spread
out and made resumable, because the embedding limit stopped batches partway.

**The handbook's example query broke the parser.** In "Find me affordable homes in Pasadena and
tell me whether prices are rising", the Week 2 parser read the city as "Pasadena and tell me
whether prices are rising". I fixed it by matching against the real city names in the database.

**Gaps between weeks.** Weeks 4 and 6 worked as separate skills, but the Week 9 orchestrator
originally didn't use them, so follow-up questions and description searches didn't work over
WhatsApp. I only caught this when I walked through the final demo script, and fixed it in
Week 12. Testing the full user journey earlier would have caught it sooner.

## What I would change

- **Use a paid API tier for anything live.** The free tier was fine for building, but too
  unpredictable for a demo or real users. A few dollars of usage would remove most limits.
- **Add an AI fallback to routing.** Keyword rules are fast but brittle with unusual wording.
  I'd keep them first and ask the model only when no rule matches.
- **Move sessions into the database.** Sessions are JSON files, which works for one user but
  wouldn't scale to many.
- **Anchor dates to the data, not today.** The sold data ends in September 2026, so "last 12
  months" and the 6-month comp window shrink as time passes. Windows should count back from the
  newest sale in the table.
- **Embed every city.** Semantic search only covers five cities because of the embedding limits.
- **Test end to end from the start.** Each week's tests passed on their own, but the real test is
  a full conversation on WhatsApp. I'd write that conversation test in Week 9, not Week 12.
