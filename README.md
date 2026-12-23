# Lead → CRM Chatbot (Telegram / WhatsApp, n8n)

A chatbot for a property broker (demo brand **Pehla Ghar Realty**, made up). It saves every new
enquiry to a Google Sheets CRM and moves the lead **New → Engaged → Booked** as the chat goes on.
On a booking it creates a Google Calendar event with a **Google Meet link** and sends it in the chat.
It understands English and Hinglish.

Built for The Why Company Full-Stack / AI Intern assessment. The live demo runs on **Telegram**.
The WhatsApp (Meta Cloud API) path is built and received real messages, but Meta blocked the
replies until the business account is verified. See [docs/writeup.md](docs/writeup.md).

## Try it

- **Bot:** [t.me/PehlaGharRealtyBot](https://t.me/PehlaGharRealtyBot). Tap START, then e.g. `Looking for a 3BHK in Gurugram, budget 1.2 Cr` → `book a call tomorrow 4pm`.
- **CRM (view only):** [Google Sheet](https://docs.google.com/spreadsheets/d/1KeKPxBZvbAjT5lAwsG-g70oFTQJwvubD5LuSBJgFVKY/edit?gid=0#gid=0). Watch your row's stage move New → Engaged → Booked.

The bot is hosted on Railway (n8n + Postgres, trial plan), so it replies without my laptop running.
Pehla Ghar Realty is a demo brand: no real calls will be made.

![Railway: n8n and Postgres online](assets/railway.png)

## How it works

![n8n workflow](assets/workflow.png)

```
Telegram / WhatsApp ─► n8n (Railway, or Docker + Cloudflare tunnel locally)
  1. Input:        Chat In → Normalize Message → Check Duplicate → Ack Webhook (200) → Duplicate or Invalid?
  2. Lookup + AI:  Find Lead (Sheets) → Load Lead State → AI Extract Intent (OpenRouter, free models)
  3. Stage rule:   Decide Stage → Is New Booking?
  4. Booking + CRM: Create Meet Event (Calendar) → Build Reply → Send Reply → Upsert Lead → Log Messages
```

**Stage rule:** the AI proposes, the code decides, and stages only move forward.
- **New:** the first message from a contact.
- **Engaged:** a later reply that shares a need or budget (BHK, locality, "80 lakh"…).
- **Booked:** an explicit booking ("book a call tomorrow 4pm", "call book kar do"), a "yes/haan" right after the bot offered a call, or the AI's booking intent.

Only the first booking creates an event. Keyword rules take over if the AI is down. After a booking, the bot asks
"anything else?". A short "no" closes the chat, and the next message starts a new enquiry row (`#2`).

## Files

| Path | What |
|---|---|
| `exports/lead-crm-workflow.json` | The n8n workflow (no keys inside) |
| `workflow-src/*.js` | Source of every Code node (`decide.js` = the stage rule) |
| `workflow-src/gen.js` | Builds the workflow JSON from those files |
| `workflow-src/deploy.sh` | Build → import into n8n → publish → restart |
| `workflow-src/telegram-webhook.sh` | Points the Telegram bot at the tunnel |
| `workflow-src/doctor.js` | Health check: n8n, tunnel, keys, Meta account status |
| `docker-compose.yml` | Runs n8n; passes keys from `.env` as environment variables |
| `start.sh` | One command: tunnel + n8n + workflow + Telegram webhook |

## Run it

1. Install Docker and `cloudflared`. Copy `.env.example` to `.env` and fill it in.
2. Create a Google Sheet with tabs **Leads**
   (`phone, name, first_message, stage, need, budget, last_reply, booking_time, meeting_link, message_count, created_at, updated_at`)
   and **Messages** (`timestamp, phone, direction, text, message_sid`).
3. `docker compose up -d`, open http://localhost:5678, create Google Sheets + Google Calendar
   OAuth credentials, import `exports/lead-crm-workflow.json`, and select your Sheet and credentials in the
   Sheets and Calendar nodes.
4. `./start.sh` (and `./start.sh stop` to stop). Message your bot.

Keys live only in `.env` (read by Code nodes via `$env`). Google logins live in n8n's credential store.
Neither is in the workflow file.
