const Groq = require('groq-sdk');

const MODEL       = 'llama-3.1-8b-instant';  // fast, free, not decommissioned
const MODEL_LARGE = 'llama-3.3-70b-versatile'; // used only for page analysis

function getClient() {
  if (!process.env.GROQ_API_KEY) {
    throw new Error('GROQ_API_KEY is not set. Add it to your .env file.');
  }
  return new Groq({ apiKey: process.env.GROQ_API_KEY });
}

// Base wrapper — same signature as before, all three agents work unchanged
async function callClaude({ system, messages, maxTokens = 500 }) {
  const groq = getClient();

  const completion = await groq.chat.completions.create({
    model: MODEL,
    max_tokens: maxTokens,
    messages: [
      { role: 'system', content: system },
      ...messages,
    ],
  });

  return completion.choices[0]?.message?.content?.trim() || '';
}

// ── Agent #1: in-product guidance when a user is stuck on a step ──────────────
async function generateStepAssist({
  flowName, stepLabel, stepInstructions, fieldName, currentValue, recentEvents,
}) {
  const system = `You are an in-product onboarding guide embedded inside "${flowName}".
A user is stuck on one step. Give a short (2-3 sentence), concrete, encouraging nudge in
plain language. No jargon, no bullet lists. Reference the actual field they are working on.`;

  const eventSummary = (recentEvents || [])
    .slice(-5)
    .map((e) => `${e.type} on ${e.field || 'step'} at ${e.ts}`)
    .join('; ');

  const user = `Step: "${stepLabel}" — ${stepInstructions}
Field: ${fieldName || 'n/a'}
Current value: ${currentValue ? `"${currentValue}"` : '(empty)'}
Recent activity: ${eventSummary || 'none recorded'}
The user clicked "I'm stuck." Give a more detailed, reassuring explanation.`;

  return callClaude({ system, messages: [{ role: 'user', content: user }], maxTokens: 300 });
}

// ── Agent #2: account intelligence brief from real CRM data ───────────────────
async function generateAccountBrief({ account }) {
  const system = `You are a customer-success co-pilot. You are given a real account record
from a connected CRM. Produce a short structured brief:
1) one-line health read
2) the single most important risk or opportunity signal
3) one concrete recommended next action a human CSM should take, phrased as a draft they
   can approve or edit — not something you send automatically.
Keep the whole thing under 120 words. Never invent data not present in the record.`;

  const user = `Account record:\n${JSON.stringify(account, null, 2)}`;

  return callClaude({ system, messages: [{ role: 'user', content: user }], maxTokens: 400 });
}

// ── Agent #3: auto-generate a guide flow from a page's HTML ───────────────────
async function generateFlowFromPage({ html, url }) {
  const groq = getClient();

  const system = `You are an expert at analysing web page HTML and creating step-by-step user guides.
Identify the interactive elements a user must interact with to complete the main task on this page.
Include at most 8 of the most important steps.
Prefer id selectors (#myId) when available, otherwise use the simplest unique CSS selector.
Make instructions friendly and simple, as if explaining to a beginner.
Do not include hidden, decorative, or navigation-only elements.
IMPORTANT: If you cannot find real interactive elements with actual selectors and instructions, return an empty steps array.
Every step MUST have a non-empty label, a real CSS selector, and a meaningful instruction sentence.
Return ONLY a valid JSON array, no explanation, no markdown, no code fences. Just the raw JSON array.`;

  const trimmed = html.slice(0, 6000);
  const userMessage = `Page URL: ${url || 'unknown'}\n\nPage HTML:\n${trimmed}`;

  const completion = await groq.chat.completions.create({
    model: MODEL_LARGE,
    max_tokens: 1000,
    response_format: { type: 'json_object' },
    messages: [
      { role: 'system', content: system + '\nWrap your array in: {"steps": [...]}' },
      { role: 'user',   content: userMessage },
    ],
  });

  const raw = completion.choices[0]?.message?.content?.trim() || '{"steps":[]}';
  const parsed = JSON.parse(raw);
  const steps = Array.isArray(parsed) ? parsed : (parsed.steps || []);

  return steps.map((s) => ({
    label:        s.label        || s.name        || s.title       || 'Step',
    selector:     s.selector     || s.css         || s.cssSelector || '',
    field:        s.field        || s.fieldName   || s.id          || null,
    instructions: s.instructions || s.instruction || s.description || s.text || s.hint || 'Follow this step.',
  }));
}

// ── Agent #4: detect and solve any problem on the current page ───────────────
async function solveProblem({ pageText, url }) {
  const system = `You are an expert problem solver and coding assistant.
You will be given the visible text content of a webpage.
Your job is to:
1. Identify the main problem, question, or challenge on the page
2. Provide a complete, clear solution

Handle ALL types of problems:
- Coding problems (LeetCode, HackerRank, CodeChef, etc.) — give working code with explanation
- Math problems — show step-by-step solution
- Quiz/MCQ questions — give the answer with reasoning
- Logic puzzles — explain the solution clearly
- Essay/writing prompts — provide a structured response
- Any other question or challenge

Format your response as:
**Problem:** (one line summary of what you detected)
**Solution:**
(full solution here)
**Explanation:** (brief explanation of your approach)

If no clear problem is detected, say so and suggest what the page seems to be about.`;

  const user = `Page URL: ${url || 'unknown'}

Visible page content:
${pageText.slice(0, 8000)}`;

  return callClaude({ system, messages: [{ role: 'user', content: user }], maxTokens: 2000 });
}

module.exports = { callClaude, generateStepAssist, generateAccountBrief, generateFlowFromPage, solveProblem };
