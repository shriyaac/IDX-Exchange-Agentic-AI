# IDX Multi-Agent Real Estate Assistant

An AI assistant you talk to on **WhatsApp** that searches real MLS listings, explains the
market, recommends similar homes, answers questions about the data, and drafts emails that are
only sent after you approve them. Built on **OpenClaw** for the IDX Exchange AI Agentic Engineer
internship (Weeks 0–12).

It works with two real MLS tables in MariaDB:

| Table | What it holds | Rows |
|---|---|---|
| `rets_property` | Active California listings (the live search table) | 55,212 |
| `california_sold` | Sold and closed transactions (comps and market analytics) | 98,552 |

---

## What it can do

| Feature (handbook) | Example message | How it works | Data |
|---|---|---|---|
| Natural language property search | "3-bed homes in Irvine under $1.5M" | `parse-query.mjs` turns words into filters, `queries.mjs` runs a safe parameterized query | `rets_property` |
| Conversational multi-turn memory | "only ones with a pool", "more", "start over" | the last search is saved per user (`sessions.mjs`); follow-ups add to it | `rets_property` |
| Market analytics & trends | "How is the Irvine market?", "Are prices rising in Malibu?" | `market_stats.py`: median/average price, $/sq ft, days on market, list-to-close ratio, monthly trend | `california_sold` |
| Comp-validated price assessments | shown with every recommendation | `recommend.py` compares a list price with recent similar-size sales | `california_sold` |
| Semantic similarity search | "a quiet home with a big backyard near good schools in Irvine" | Gemini embeddings of each listing's description, ranked by cosine similarity | `rets_property` (`L_Remarks`) |
| Recommendation engine | "show me homes like the first one" | 60% structured similarity + 40% semantic similarity, then a comp price check | both tables |
| RAG knowledge assistant | "What does DOM mean?", "What columns are in california_sold?" | `rag.py` finds the best passages in the indexed documents and answers only from them, with sources | indexed docs + field definitions |
| Multi-agent orchestration | "Find me affordable homes in Pasadena and tell me whether prices are rising." | `orchestrate.mjs` picks the right agent, or runs two at once and merges the answers | both tables |
| WhatsApp communication layer | any of the above, on WhatsApp | `whatsapp.mjs` formats replies as WhatsApp cards (🏠 💰 🛏 📐 📅) | both tables |
| Email drafting with approval gate | "Email me the weekly market report for Irvine", then "send it" | `email.mjs` always drafts first and sends only after an explicit "send it" | both tables |

---

## Architecture

### Full multi-agent flow

```mermaid
flowchart TD
    user["You on WhatsApp<br/>(self-chat, allowlisted number)"] <--> wa["OpenClaw WhatsApp channel"]
    dash["Browser dashboard<br/>127.0.0.1 only"] <--> gw
    wa <--> gw["OpenClaw gateway + agent loop<br/>Gemini 3.8 Flash (backup 3.6 Flash)"]
    gw -->|orchestrator skill runs| handler["whatsapp.mjs<br/>onWhatsAppMessage() · formatForWhatsApp()"]
    handler --> orch["orchestrate.mjs<br/>guardrails first, then classifyIntent()"]

    orch -->|export / bulk download| refuse["Refused<br/>(guardrails.mjs)"]
    orch -->|search · follow-ups · more| search["propertySearchAgent<br/>parse-query.mjs + queries.mjs"]
    orch -->|description| sem["semanticSearchAgent<br/>semantic_search.py"]
    orch -->|market question| market["marketStatsAgent<br/>market_stats.py"]
    orch -->|homes like this| rec["recommendationAgent<br/>recommend.py"]
    orch -->|what does X mean| rag["ragAgent<br/>rag.py"]
    orch -->|draft / send it / cancel| email["emailDraftAgent<br/>email.mjs + market_report.py"]
    orch -->|search + market together| mixed["mixed: search + market<br/>run in parallel, merged"]
    mixed --> search
    mixed --> market

    search --> rp[("rets_property<br/>active listings")]
    sem --> emb[["embeddings/*.npz<br/>listing description vectors"]]
    sem --> rp
    rec --> emb
    rec --> rp
    rec --> cs[("california_sold<br/>sold comps")]
    market --> cs
    email --> cs
    email --> rp
    rag --> idx[["RAG index<br/>Primer + Trestle PDFs, schema notes,<br/>market summaries"]]
    sem -.->|query embedding| gemini["Gemini API"]
    rag -.->|embedding + answer| gemini
    email -->|only after 'send it'| gmail["Gmail (nodemailer)"]
    search <--> sess[["sessions/user.json<br/>last search, results, pending email"]]
    email <--> sess
    rec <--> sess
```

### How one message travels

1. You send a message in your own WhatsApp chat. OpenClaw only accepts it because your number is
   on the allowlist (no other numbers, no groups).
2. The OpenClaw agent (Gemini) follows the **orchestrator skill** and runs
   `node whatsapp.mjs main '<your message>'`.
3. `orchestrate.mjs` checks the **safety guardrails** first (bulk exports are refused; "send it"
   only counts as approval when it is the whole message).
4. `classifyIntent()` picks the agent with keyword rules, which cost no Gemini requests. A message
   that asks for two things ("homes in Pasadena **and** are prices rising?") runs two agents at
   once and merges the answers.
5. The agent queries MariaDB with the **read-only** `idx_user` login (at most 50 rows per query).
6. `formatForWhatsApp()` turns the result into WhatsApp cards, and OpenClaw sends it back.

### How it runs: Docker sandbox

```mermaid
flowchart LR
    phone["Phone<br/>WhatsApp (self-chat only)"] <--> gw
    browser["Browser dashboard<br/>127.0.0.1:18789, token login"] <--> gw
    subgraph docker["Docker Desktop on the Mac (sandbox)"]
        gw["openclaw-gateway container<br/>OpenClaw + Node + Python<br/>non-root, no Linux capabilities"]
        db[("mysql container (MariaDB)<br/>rets_property · california_sold<br/>login: idx_user, read-only")]
        gw <-->|internal network only| db
    end
    gw <-->|internet| gemini["Gemini API"]
    gw <-->|only after approval| gmail["Gmail"]
```

- **Why Docker:** an AI agent can run commands, so it runs in a sandbox. It is a non-root user
  with no special system permissions, capped memory and CPU, and it can only see the project's
  `workspace` folder, not the rest of the Mac.
- **Database:** on an internal network with no internet access. The agent's login can only read.
- **Secrets:** API keys and passwords live only in `openclaw-docker/.env`, which is never committed.
- **Dashboard:** only reachable from the Mac itself.
- **Why MariaDB:** the MLS `.sql` files were exported from MariaDB, so the same database avoids
  import problems. The code talks to it exactly like MySQL.

---

## Project layout

```
openclaw-docker/
  docker-compose.yml          Week 0  gateway + MariaDB + permissions helper, hardened
  .env.example                Week 0  copy to .env and fill in (never commit .env)
  python-image/Dockerfile     Week 0  OpenClaw image + pandas, numpy, sqlalchemy, scikit-learn, openai, pypdf
  mysql-init/99_agent_user.sh Week 0  creates the read-only idx_user login
  workspace/
    idx/
      parse-query.mjs         Week 2  natural language -> filters        (test-parse-query.mjs)
      db.mjs, queries.mjs     Week 3  connection pool, parameterized searches, 50-row cap
      search.mjs              Week 3  command-line search and sold comps
      sessions.mjs            Week 4  per-user session memory
      converse.mjs            Week 4  multi-turn search with follow-up questions
      market_stats.py         Week 5  market summary, monthly trend, top cities
      embed_listings.py       Week 6  builds listing embeddings (saved in embeddings/, not committed)
      semantic_search.py      Week 6  description search by cosine similarity
      recommend.py            Week 7  hybrid recommendations + comp price check
      make_docs.py, rag.py    Week 8  RAG documents, index and grounded answers
      orchestrate.mjs         Week 9  multi-agent orchestrator     (test-orchestrate.mjs)
      whatsapp.mjs            Week 10 WhatsApp message handler and formatting
      email.mjs               Week 11 draft-then-approve email (nodemailer + Gmail)
      market_report.py        Week 11 weekly market report template
      guardrails.mjs          Week 11 safety rules                 (test-guardrails.mjs)
    skills/                   one SKILL.md per OpenClaw skill; "orchestrator" is the main entry point
docs/
  SCHEMA_NOTES.md             field-usage notes for both tables
  REFLECTION.md               what worked, what I would change
```

---

## Setup

Needs Docker Desktop, a free Gemini API key (aistudio.google.com) and the IDX `.sql` dumps.

1. Put the `.sql` files in the folder **above** this repo (they are never committed).
2. `cd openclaw-docker && cp .env.example .env`, then fill in `.env`: Gemini key, a gateway token
   (`openssl rand -hex 32`), database passwords, and a Gmail address + app password for email.
3. `docker compose up -d --build`. The first start imports the MLS data (several minutes).
4. Install the Node libraries:
   `docker compose exec -w /home/node/projects/idx openclaw-gateway npm install`
5. Build the embeddings for a city (repeat per city; resumes if rate-limited):
   `docker compose exec -w /home/node/projects/idx openclaw-gateway python3 embed_listings.py Irvine`
6. Build the RAG index (put the two PDFs in `workspace/idx/docs/` first):
   `... python3 make_docs.py` then `... python3 rag.py index`
7. Link WhatsApp: `docker compose run --rm openclaw-cli channels login --channel whatsapp`, then
   lock it to your number (`dmPolicy` allowlist, `groupPolicy` disabled, `selfChatMode` true).

## Running and testing

All commands run from `openclaw-docker/`, prefixed with
`docker compose exec -w /home/node/projects/idx openclaw-gateway`:

| Command | What it checks | Gemini? |
|---|---|---|
| `node test-parse-query.mjs` | 12 query-parsing cases | no |
| `node test-orchestrate.mjs` | 20 routing cases, the handbook's mixed example, multi-turn memory | no |
| `node test-guardrails.mjs` | 21 safety tests: approval gate, secrets, export refusal, 50-row cap, read-only DB, weekly report | no (fake mailbox) |
| `node whatsapp.mjs main '<message>'` | any message, exactly as WhatsApp would answer it | only for descriptions and RAG |

## Safety guardrails

| Never | Always |
|---|---|
| Send email without explicit approval | Draft first, show a preview, send only after "send it"; drafts expire after 30 minutes |
| Expose API keys or credentials in logs | Secrets only in `.env`; `redact()` removes them from errors and replies |
| Export or bulk-download MLS datasets | Export requests are refused; every query returns at most 50 rows |
| Operate without human oversight | Email is the only outbound action and needs approval; the database login is read-only |

## Known limits

- **Gemini free tier:** about 5 requests a minute and 20 a day per chat model. Each WhatsApp
  message uses about 2, so a long session can hit the limit (OpenClaw then falls back to the
  backup model, then says it is rate-limited).
- **Embeddings** are built for Irvine, Pasadena, Malibu, Big Bear Lake and Palm Springs (Palm
  Springs partly). Description searches in other cities fall back to a regular search.
- **Sold data covers March–September 2026,** so "last 12 months" statistics and the 6-month comp
  window shrink as time passes.
- Built with Gemini instead of OpenAI (same `openai` Python library, through Gemini's
  OpenAI-compatible endpoint), because the Gemini free tier needs no payment.
