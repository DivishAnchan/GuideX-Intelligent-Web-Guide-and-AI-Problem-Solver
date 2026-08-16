const fs = require('fs');
const path = require('path');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILES = {
  flows: path.join(DATA_DIR, 'flows.json'),
  events: path.join(DATA_DIR, 'events.json'),
  accounts: path.join(DATA_DIR, 'accounts.json'),
};

function ensureFile(file, fallback) {
  if (!fs.existsSync(file)) {
    fs.writeFileSync(file, JSON.stringify(fallback, null, 2));
  }
}

function init() {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
  ensureFile(FILES.flows, { flows: [] });
  ensureFile(FILES.events, { events: [] });
  ensureFile(FILES.accounts, { accounts: [] });
}

function read(key) {
  return JSON.parse(fs.readFileSync(FILES[key], 'utf8'));
}

function write(key, data) {
  fs.writeFileSync(FILES[key], JSON.stringify(data, null, 2));
}

// ---- Flows ----
function getFlow(flowId) {
  const { flows } = read('flows');
  return flows.find((f) => f.id === flowId);
}

function listFlows() {
  return read('flows').flows;
}

function upsertFlow(flow) {
  const data = read('flows');
  const idx = data.flows.findIndex((f) => f.id === flow.id);
  if (idx >= 0) data.flows[idx] = flow;
  else data.flows.push(flow);
  write('flows', data);
  return flow;
}

// ---- Events (real interaction log — this is what powers "detect hesitation" later) ----
function logEvent(event) {
  const data = read('events');
  const record = { id: Date.now() + '-' + Math.random().toString(36).slice(2, 8), ts: new Date().toISOString(), ...event };
  data.events.push(record);
  write('events', data);
  return record;
}

function getEventsForUser(userId, flowId) {
  return read('events').events.filter((e) => e.userId === userId && (!flowId || e.flowId === flowId));
}

// ---- Accounts (normalized account picture pulled from connectors) ----
function upsertAccount(account) {
  const data = read('accounts');
  const idx = data.accounts.findIndex((a) => a.id === account.id);
  if (idx >= 0) data.accounts[idx] = { ...data.accounts[idx], ...account, updatedAt: new Date().toISOString() };
  else data.accounts.push({ ...account, updatedAt: new Date().toISOString() });
  write('accounts', data);
  return account;
}

function listAccounts() {
  return read('accounts').accounts;
}

module.exports = {
  init,
  getFlow,
  listFlows,
  upsertFlow,
  logEvent,
  getEventsForUser,
  upsertAccount,
  listAccounts,
};
