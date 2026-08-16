require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');

const db = require('./lib/db');
const agent = require('./lib/agent');
const hubspot = require('./lib/connectors/hubspot');

db.init();

// Seed a default flow on first run so the widget has something real to render.
if (!db.getFlow('invoice-create')) {
  db.upsertFlow({
    id: 'invoice-create',
    name: 'Create an invoice',
    steps: [
      { label: 'Client name', selector: '#f-client', field: 'in-client', instructions: "Enter the client's name." },
      { label: 'Amount', selector: '#f-amount', field: 'in-amount', instructions: 'Enter the invoice amount.' },
      { label: 'Due date', selector: '#f-due', field: 'in-due', instructions: 'Pick a due date.' },
      { label: 'Payment terms', selector: '#f-terms', field: 'in-terms', instructions: 'Choose payment terms.' },
      { label: 'Submit', selector: '#f-submit', field: null, instructions: 'Submit the invoice.' },
    ],
  });
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' }));
app.use(express.static(path.join(__dirname, 'public')));

// ---------- Flows ----------
app.get('/api/flows', (req, res) => {
  res.json(db.listFlows());
});

app.get('/api/flows/:id', (req, res) => {
  const flow = db.getFlow(req.params.id);
  if (!flow) return res.status(404).json({ error: 'flow not found' });
  res.json(flow);
});

app.post('/api/flows', (req, res) => {
  const { id, name, steps, url } = req.body;
  if (!id || !name || !Array.isArray(steps)) {
    return res.status(400).json({ error: 'id, name, and steps[] are required' });
  }
  const flow = db.upsertFlow({ id, name, steps, url: url || null });
  res.json(flow);
});

// ---------- Event logging (real interaction data — feeds "detect hesitation" later) ----------
app.post('/api/events', (req, res) => {
  const { userId, flowId, stepIndex, type, field } = req.body;
  if (!userId || !flowId || type === undefined) {
    return res.status(400).json({ error: 'userId, flowId, and type are required' });
  }
  const event = db.logEvent({ userId, flowId, stepIndex, type, field });
  res.json(event);
});

// ---------- Agent: live in-product assist ----------
app.post('/api/agent/assist', async (req, res) => {
  const { flowId, stepIndex, currentValue, userId } = req.body;
  const flow = db.getFlow(flowId);
  if (!flow) return res.status(404).json({ error: 'flow not found' });
  const step = flow.steps[stepIndex];
  if (!step) return res.status(400).json({ error: 'invalid stepIndex' });

  db.logEvent({ userId: userId || 'anonymous', flowId, stepIndex, type: 'stuck', field: step.field });
  const recentEvents = db.getEventsForUser(userId || 'anonymous', flowId);

  try {
    const text = await agent.generateStepAssist({
      flowName: flow.name,
      stepLabel: step.label,
      stepInstructions: step.instructions,
      fieldName: step.field,
      currentValue,
      recentEvents,
    });
    res.json({ text });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// ---------- Agent: auto-generate a flow from a page's HTML ----------
app.post('/api/agent/generate-flow', async (req, res) => {
  const { html, url } = req.body;
  if (!html) return res.status(400).json({ error: 'html is required' });

  try {
    // generateFlowFromPage returns a parsed array directly — no text matching needed
    const steps = await agent.generateFlowFromPage({ html, url });

    // Filter out any empty/useless steps the AI may have hallucinated
    const validSteps = steps.filter(s => s.instructions && s.instructions !== 'Follow this step.' && s.selector);

    if (!Array.isArray(validSteps) || validSteps.length === 0) {
      return res.status(502).json({ error: 'AI could not find interactive elements on this page. This usually happens on JavaScript-heavy apps (like ChatGPT). Try on a page with a visible form or inputs.' });
    }

    res.json(validSteps);
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});
// ---------- Agent: solve any problem on the current page ----------
app.post('/api/agent/solve', async (req, res) => {
  const { pageText, url } = req.body;
  if (!pageText) return res.status(400).json({ error: 'pageText is required' });
  try {
    const solution = await agent.solveProblem({ pageText, url });
    res.json({ solution });
  } catch (err) {
    res.status(502).json({ error: err.message });
  }
});

// ---------- Connector: real HubSpot data ----------
app.get('/api/connectors/hubspot/contacts', async (req, res) => {
  try {
    const contacts = await hubspot.listContacts(Number(req.query.limit) || 10);
    res.json(contacts);
  } catch (err) {
    const status = err.code === 'CONNECTOR_NOT_CONFIGURED' ? 400 : 502;
    res.status(status).json({ error: err.message });
  }
});

// ---------- Agent: account-intelligence brief from real CRM data ----------
app.get('/api/connectors/hubspot/contacts/:id/brief', async (req, res) => {
  try {
    const account = await hubspot.getContactWithDeals(req.params.id);
    db.upsertAccount(account);
    const brief = await agent.generateAccountBrief({ account });
    res.json({ account, brief });
  } catch (err) {
    const status = err.code === 'CONNECTOR_NOT_CONFIGURED' ? 400 : 502;
    res.status(status).json({ error: err.message });
  }
});

app.get('/api/accounts', (req, res) => {
  res.json(db.listAccounts());
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Guide agent server running at http://localhost:${PORT}`);
  if (!process.env.GROQ_API_KEY) {
    console.warn('WARNING: GROQ_API_KEY not set — agent endpoints will fail until you add it to .env');
  }
  if (!process.env.HUBSPOT_PRIVATE_APP_TOKEN) {
    console.warn('NOTE: HUBSPOT_PRIVATE_APP_TOKEN not set — the HubSpot connector endpoints will 400 until you add it.');
  }
});
