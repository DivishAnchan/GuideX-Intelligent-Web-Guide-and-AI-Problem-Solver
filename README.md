# Guide Agent

An AI-powered Chrome extension + Node.js backend that works on **any website**. It has two modes:

- **🗺 Guide Mode** — scans any webpage and auto-generates a step-by-step interactive guide using AI
- **🧠 Solve Mode** — detects problems or questions on the page (LeetCode, math, quizzes, etc.) and gives a full solution

No manual setup required for the user. Just click the extension icon and the AI does the rest.

---

## Demo

| Guide Mode | Solve Mode |
|---|---|
| Click icon → AI scans the page → step-by-step guide with highlights | Click icon → AI reads the problem → full solution with code |

---

## Tech Stack

| Layer | Technology |
|---|---|
| Backend | Node.js + Express |
| AI / LLM | [Groq API](https://console.groq.com) — `llama-3.1-8b-instant` + `llama-3.3-70b-versatile` |
| Chrome Extension | Manifest V3 (vanilla JS, no build step) |
| Persistence | JSON file storage (`data/` folder) |
| CRM Connector | HubSpot API (optional) |

---

## Project Structure

```
guide-agent/
├── server.js                   # Express server — all API routes
├── package.json
├── .env                        # Your API keys (never commit this)
├── .env.example                # Template for .env
│
├── lib/
│   ├── agent.js                # All AI agents (Groq API calls)
│   ├── db.js                   # JSON file database
│   └── connectors/
│       └── hubspot.js          # HubSpot CRM connector (optional)
│
├── public/
│   └── index.html              # Web demo (invoice form + guide widget)
│
├── extension/                  # Chrome extension
│   ├── manifest.json
│   ├── popup.html
│   ├── popup.js
│   └── content.js
│
└── data/                       # Auto-created on first run
    ├── flows.json              # Saved guides per website
    ├── events.json             # User interaction logs
    └── accounts.json           # CRM account cache
```

---

## API Endpoints

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/flows` | List all saved flows |
| GET | `/api/flows/:id` | Get a specific flow |
| POST | `/api/flows` | Create or update a flow |
| POST | `/api/events` | Log a user interaction event |
| POST | `/api/agent/assist` | AI help when user is stuck on a step |
| POST | `/api/agent/generate-flow` | Auto-generate a guide from page HTML |
| POST | `/api/agent/solve` | Detect and solve any problem on a page |
| GET | `/api/connectors/hubspot/contacts` | List HubSpot contacts (optional) |
| GET | `/api/connectors/hubspot/contacts/:id/brief` | AI brief for a contact (optional) |
| GET | `/api/accounts` | List cached accounts |

---

## Setup & Installation

### Prerequisites

- [Node.js](https://nodejs.org) v18 or higher
- Google Chrome browser
- A free [Groq API key](https://console.groq.com/keys)

### 1. Clone the repository

```bash
git clone https://github.com/your-username/guide-agent.git
cd guide-agent
```

### 2. Install dependencies

```bash
npm install
```

### 3. Create your `.env` file

```bash
# Windows
copy .env.example .env

# Mac/Linux
cp .env.example .env
```

### 4. Add your Groq API key

Open `.env` and fill in:

```env
GROQ_API_KEY=gsk_your_key_here
```

Get a free key at [console.groq.com/keys](https://console.groq.com/keys) — no credit card needed.

### 5. Start the server

```bash
npm start
```

You should see:
```
Guide agent server running at http://localhost:3000
```

### 6. Load the Chrome extension

1. Open Chrome and go to `chrome://extensions`
2. Turn on **Developer mode** (toggle, top-right)
3. Click **Load unpacked**
4. Select the `extension` folder from this project
5. Click the puzzle icon 🧩 in Chrome toolbar → pin the **Guide Agent** icon

---

## How to Use

### Guide Mode — Auto-generate a guide for any website

1. Go to any website (e.g. a signup form, checkout page, Google)
2. Click the **Guide Agent** icon in the toolbar
3. Click **🗺 Guide mode** tab
4. If no guide exists → click **✨ Auto-generate guide with AI**
5. AI scans the page and builds a step-by-step guide in seconds
6. Click **▶ Start guide** — a widget appears on the page highlighting each element
7. Use **Next step** to progress, **I'm stuck** to get AI help on any step

> Next time you visit the same site, the guide is saved and ready instantly.

### Solve Mode — Solve any problem on the page

1. Go to any page with a problem or question (LeetCode, HackerRank, math sites, quizzes)
2. Click the **Guide Agent** icon
3. Click **🧠 Solve mode** tab
4. Click **🧠 Detect & solve problem**
5. AI reads the page, identifies the problem, and shows a full solution with explanation
6. Use the **📋 Copy solution** button to copy the answer

**Works with:**
- LeetCode / HackerRank / CodeChef coding problems
- Math problems
- Multiple choice / quiz questions
- Logic puzzles
- Essay prompts
- Any visible question on a webpage

---

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `GROQ_API_KEY` | ✅ Yes | Groq API key for AI features. Get free at [console.groq.com/keys](https://console.groq.com/keys) |
| `HUBSPOT_PRIVATE_APP_TOKEN` | ❌ Optional | HubSpot private app token for CRM features |
| `PORT` | ❌ Optional | Server port (default: `3000`) |

---

## AI Agents

The project has four AI agents all powered by Groq:

| Agent | Model | Purpose |
|---|---|---|
| `generateStepAssist` | llama-3.1-8b-instant | Gives contextual help when user clicks "I'm stuck" |
| `generateAccountBrief` | llama-3.1-8b-instant | Drafts a next-action brief from CRM account data |
| `generateFlowFromPage` | llama-3.3-70b-versatile | Scans page HTML and auto-creates a guide flow |
| `solveProblem` | llama-3.1-8b-instant | Detects and solves any problem from page text |

---

## Development

Run with auto-restart on file changes:

```bash
npm run dev
```

---

## Optional: HubSpot CRM Integration

If you want the account intelligence features:

1. Create a free [HubSpot developer account](https://developers.hubspot.com)
2. Go to **Settings → Integrations → Private Apps**
3. Create an app with `crm.objects.contacts.read` and `crm.objects.deals.read` scopes
4. Copy the token and add it to `.env`:
   ```env
   HUBSPOT_PRIVATE_APP_TOKEN=your_token_here
   ```
5. Restart the server
6. Open `http://localhost:3000` and go to the **Account intelligence** tab

---

## Important Notes

- **Keep the server running** while using the extension. Closing the terminal stops the AI features.
- **The extension works on any `http://` or `https://` website** — not on `chrome://` internal pages.
- **JavaScript-heavy apps** (like ChatGPT, Gmail) may not generate guides well since their HTML is rendered dynamically. Guide mode works best on traditional HTML pages with forms.
- **Never commit your `.env` file** — it contains your API keys. It is already in `.gitignore`.

---

## License

MIT
