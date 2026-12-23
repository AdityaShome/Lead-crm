# AI Lead CRM Chatbot: Write-up

*Demo brand: Pehla Ghar Realty (made up), a property broker for Gurugram, Noida and Delhi NCR*

**1. Which tools did you choose, and why?**
**n8n** (self-hosted in Docker), so the whole flow can be seen, organised in four labelled sections, and exported as one JSON file. It costs nothing to run. **Google Sheets** is the CRM. It's free, a broker can open it with no training, and it has two tabs: *Leads* (one row per enquiry) and *Messages* (a full chat log). **Google Calendar** creates a real **Google Meet** link for each booking. **OpenRouter free models** do the AI work: reading intent, need, budget and booking time, and writing the reply in English or Hinglish. A list of fallback models covers it when one model is busy. **Cloudflare Tunnel** gives my laptop a public webhook URL. For the **chat app** I built for **WhatsApp (Meta Cloud API)** first. Messages came in and were processed, but Meta blocked delivery of the replies. The live demo therefore runs on **Telegram**, using the same workflow (see question 5).

**2. What rule moves a lead from one stage to the next?**
The AI only *suggests* an intent. Code (the *Decide Stage* node) makes the decision, and stages only move forward:

- **New:** the first message from a contact creates exactly one row.
- **Engaged:** a later reply shares a real need or budget (BHK, locality, "80 lakh", "1.2 Cr"). A repeated "hi" doesn't count.
- **Booked:** one of three things happens:
  - the user asks to book, e.g. "book a call tomorrow 4pm" or "kal 5 baje call book kar do";
  - the user says "yes / haan / theek hai" right after the bot offered a call;
  - the AI reads the message as a booking request.

  Only the first booking creates a calendar event, so there is no double booking. A past or unclear time falls back to tomorrow 11 AM.

Keyword rules back up the AI, so stages still move if the AI is down. "Nice to meet you" and "call me with prices" are not bookings.

After a booking, the bot asks "Anything else?". A short "no" closes the chat. The contact's next message starts enquiry #2 as a new row, and the old row stays as history.

**3. What would break if 500 people messaged at the same time?**

1. **The free AI limits** would break first, then the **Google Sheets API write quota** (about 60 writes a minute).
2. Next is my **single n8n instance on a laptop**, reached through a temporary tunnel.
3. Two messages from the same person arriving at the same moment could also race.

The bot already acknowledges each webhook at once and skips repeated messages. If the AI fails, the bot still replies using keywords, and failed sends are retried 3 times.

**To scale:**

- a paid AI model;
- n8n in queue mode (Redis and workers) on a small server;
- a database or a real CRM in place of Sheets;
- a per-contact lock.

**4. Roughly how much would this cost per lead or per month?**

- **Today:** ₹0. Everything runs on free tiers.
- **In production:**
  - a small server costs about ₹500–800 a month;
  - a paid small model costs about ₹0.05–0.20 per lead (5–8 messages);
  - WhatsApp replies within 24 hours of the customer's message are free on Meta. Only messages the business starts, such as reminders, cost about ₹0.1–1 each.

Total: **roughly ₹1–2 per lead, or under ₹1,500 a month for a few hundred leads.**

**5. Where did you get stuck, and what did you try?**

- **WhatsApp replies:** Twilio's free trial wouldn't send free-text replies; it needs approved templates (error 21654), and the template API isn't available on trial. With **Meta Cloud API**, my real WhatsApp message reached the bot. The lead was saved and the reply was sent to Meta, but Meta refused delivery because the business account was locked (131031: business not verified, profile incomplete). **Vonage** blocked my new account before I could test it. Upgrading Twilio would likely have fixed it, but I chose to stay free and demo on **Telegram**. The Meta path is still in the workflow, ready once the account is unlocked.
- **AI:** my Gemini project was suspended, so I moved to OpenRouter. Free models sometimes took 20 seconds or more, so I added a 12-second hard deadline with a keyword fallback.
- **Setup:** Google OAuth failed until I opened n8n through the tunnel URL instead of localhost. The free tunnel kept dying and changing its URL, so I wrote `start.sh`, which restarts it and re-points the bot in one command.

**6. If a real estate broker used this, what is one thing you would change or add?**
Connect a **listings sheet** of the broker's real projects, with price, BHK, locality, amenities and photos. The bot could then send 2–3 matching properties before booking the call, and answer "parking aur gym hai?" from real data instead of saying "the advisor will confirm". Each lead would also be assigned to an agent.

**7. Roughly how many hours did you spend?**
About **2 days**, done alongside my college lab internals. Most of that time went into getting WhatsApp providers working, not into building the bot itself. That gave me the idea for a tool that sets up and checks a WhatsApp bot automatically. I've started with a health-check script, `workflow-src/doctor.js`.
