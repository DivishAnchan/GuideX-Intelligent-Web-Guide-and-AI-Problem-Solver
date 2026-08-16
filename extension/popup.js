const SERVER = 'http://localhost:3000';

let currentTab  = null;
let currentHost = '';
let matchedFlow = null;
let generatedSteps = null;
let currentMode = 'guide'; // 'guide' | 'solve'

// ---- Helpers ----
function show(id) {
  document.querySelectorAll('.state').forEach(s => s.classList.remove('active'));
  document.getElementById(id).classList.add('active');
}

// ---- Mode tabs ----
document.getElementById('tabGuide').addEventListener('click', () => {
  currentMode = 'guide';
  document.getElementById('tabGuide').className = 'mode-tab active-guide';
  document.getElementById('tabSolve').className = 'mode-tab';
  show(matchedFlow ? 'state-found' : 'state-notfound');
  document.getElementById('headRole').textContent = matchedFlow ? 'guide ready' : 'no guide yet';
});

document.getElementById('tabSolve').addEventListener('click', () => {
  currentMode = 'solve';
  document.getElementById('tabSolve').className = 'mode-tab active-solve';
  document.getElementById('tabGuide').className = 'mode-tab';
  document.getElementById('headRole').textContent = 'problem solver';
  show('state-solve');
});

// ---- Boot ----
(async () => {
  [currentTab] = await chrome.tabs.query({ active: true, currentWindow: true });
  const url = currentTab?.url || '';

  try {
    const u = new URL(url);
    currentHost = u.hostname;
    const path = u.pathname.slice(0, 28) + (u.pathname.length > 28 ? '…' : '');
    document.getElementById('urlText').textContent = u.hostname + path;
  } catch {
    document.getElementById('urlText').textContent = url.slice(0, 50);
    document.getElementById('urlDot').style.background = '#ccc';
  }

  // Check server
  let serverOk = false;
  let flows = [];
  try {
    const res = await fetch(`${SERVER}/api/flows`, { signal: AbortSignal.timeout(2500) });
    if (res.ok) { flows = await res.json(); serverOk = true; }
  } catch { /* offline */ }

  if (!serverOk) { show('state-offline'); return; }

  // Match flow to current hostname
  matchedFlow = flows.find(f => {
    if (!f.url) return false;
    try { return new URL(f.url).hostname === currentHost; } catch { return false; }
  });

  if (matchedFlow) {
    document.getElementById('headRole').textContent = 'guide ready';
    document.getElementById('foundName').textContent = matchedFlow.name;
    document.getElementById('foundMeta').textContent =
      `${matchedFlow.steps?.length || 0} steps · matched to ${currentHost}`;
    show('state-found');
    // Removed auto-start — let user decide
  } else {
    document.getElementById('headRole').textContent = 'no guide yet';
    show('state-notfound');
  }
})();

// ================================================================
// GUIDE MODE
// ================================================================
async function startGuide(flowId, statusElId) {
  const msgEl = document.getElementById(statusElId);
  if (msgEl) { msgEl.className = ''; msgEl.textContent = 'Starting…'; }
  try {
    await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: injectGuide,
      args: [SERVER, flowId],
    });
    if (msgEl) { msgEl.className = 'ok'; msgEl.textContent = 'Guide started ✓'; }
    setTimeout(() => window.close(), 700);
  } catch (e) {
    if (msgEl) { msgEl.className = 'err'; msgEl.textContent = 'Error: ' + e.message; }
  }
}

document.getElementById('btnStart').addEventListener('click', () => {
  if (matchedFlow) startGuide(matchedFlow.id, 'statusMsg');
});

document.getElementById('btnGoCreate') && document.getElementById('btnGoCreate').addEventListener('click', () => {
  show('state-notfound');
});

document.getElementById('btnAutoGenerate').addEventListener('click', autoGenerate);
document.getElementById('btnRegenerate').addEventListener('click', autoGenerate);
document.getElementById('btnRegenerate2').addEventListener('click', autoGenerate);

async function autoGenerate() {
  show('state-generating');
  document.getElementById('headRole').textContent = 'AI scanning…';

  let html = '', pageTitle = '';
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: () => {
        const clone = document.body.cloneNode(true);
        clone.querySelectorAll(
          'script,style,svg,img,video,canvas,iframe,noscript,header,footer,nav,aside'
        ).forEach(el => el.remove());
        clone.querySelectorAll('*').forEach(el => {
          const keep = ['id','name','type','placeholder','aria-label','class','for','href','action','method'];
          Array.from(el.attributes).forEach(attr => {
            if (!keep.includes(attr.name)) el.removeAttribute(attr.name);
          });
        });
        return { html: clone.innerHTML.slice(0, 6000), title: document.title };
      },
    });
    html      = results[0].result.html;
    pageTitle = results[0].result.title;
  } catch (e) {
    show('state-notfound');
    document.getElementById('statusMsg2').style.color = '#b0300a';
    document.getElementById('statusMsg2').textContent = 'Cannot read page: ' + e.message;
    return;
  }

  try {
    const res = await fetch(`${SERVER}/api/agent/generate-flow`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ html, url: currentTab.url }),
    });
    const data = await res.json();

    if (!res.ok || data.error) {
      show('state-notfound');
      document.getElementById('statusMsg2').style.color = '#b0300a';
      document.getElementById('statusMsg2').textContent = data.error || 'AI failed to generate guide.';
      return;
    }

    generatedSteps = Array.isArray(data) ? data : data.steps || [];
    if (!generatedSteps.length) {
      show('state-notfound');
      document.getElementById('statusMsg2').style.color = '#b0300a';
      document.getElementById('statusMsg2').textContent = 'AI found no steps. Try Solve mode instead.';
      return;
    }

    const stepList = document.getElementById('stepList');
    stepList.innerHTML = '';
    generatedSteps.forEach((s, i) => {
      const div = document.createElement('div');
      div.className = 'step-pill';
      div.innerHTML = `
        <div class="step-num">${i + 1}</div>
        <div class="step-info">
          <div class="step-label">${s.label}</div>
          <div class="step-inst">${s.instructions}</div>
        </div>`;
      stepList.appendChild(div);
    });

    document.getElementById('headRole').textContent = 'guide ready';
    show('state-review');
    saveGeneratedFlow(pageTitle, generatedSteps);

  } catch (e) {
    show('state-notfound');
    document.getElementById('statusMsg2').style.color = '#b0300a';
    document.getElementById('statusMsg2').textContent = 'Server error: ' + e.message;
  }
}

async function saveGeneratedFlow(pageTitle, steps) {
  const id   = currentHost.replace(/\./g, '-') + '-guide';
  const name = pageTitle || currentHost;
  try {
    await fetch(`${SERVER}/api/flows`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, name, steps, url: currentTab.url }),
    });
    matchedFlow = { id, name, steps, url: currentTab.url };
  } catch { /* silent */ }
}

document.getElementById('btnStartGenerated').addEventListener('click', async () => {
  if (!matchedFlow) return;
  const msgEl = document.getElementById('reviewMsg');
  msgEl.textContent = 'Starting…';
  try {
    await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: injectGuide,
      args: [SERVER, matchedFlow.id],
    });
    msgEl.style.color = '#2f7d5a';
    msgEl.textContent = 'Guide started ✓';
    setTimeout(() => window.close(), 700);
  } catch (e) {
    msgEl.style.color = '#b0300a';
    msgEl.textContent = 'Error: ' + e.message;
  }
});

// ================================================================
// SOLVE MODE
// ================================================================
document.getElementById('btnSolve').addEventListener('click', async () => {
  show('state-solving');
  document.getElementById('headRole').textContent = 'solving…';

  // Extract visible text from the page
  let pageText = '', pageTitle = '';
  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: () => {
        // Get clean visible text — best for problem detection
        const clone = document.body.cloneNode(true);
        clone.querySelectorAll('script,style,nav,footer,header,aside,iframe').forEach(el => el.remove());
        // Preserve code blocks text
        const text = clone.innerText || clone.textContent || '';
        return {
          text: text.replace(/\s+/g, ' ').trim(),
          title: document.title,
        };
      },
    });
    pageText  = results[0].result.text;
    pageTitle = results[0].result.title;
  } catch (e) {
    show('state-solve');
    document.getElementById('solveMsg').style.color = '#b0300a';
    document.getElementById('solveMsg').textContent = 'Cannot read page: ' + e.message;
    return;
  }

  try {
    const res = await fetch(`${SERVER}/api/agent/solve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pageText, url: currentTab.url }),
    });
    const data = await res.json();

    if (!res.ok || data.error) {
      show('state-solve');
      document.getElementById('solveMsg').style.color = '#b0300a';
      document.getElementById('solveMsg').textContent = data.error || 'AI failed to solve.';
      return;
    }

    // Inject solution widget into the page
    await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: injectSolution,
      args: [data.solution, pageTitle],
    });

    window.close();

  } catch (e) {
    show('state-solve');
    document.getElementById('solveMsg').style.color = '#b0300a';
    document.getElementById('solveMsg').textContent = 'Error: ' + e.message;
  }
});

// ================================================================
// Inject solution widget into the page
// ================================================================
function injectSolution(solution, title) {
  document.getElementById('__solver-widget__')?.remove();

  const PURPLE = '#5b3fc8';

  const widget = document.createElement('div');
  widget.id = '__solver-widget__';
  widget.style.cssText = `
    position:fixed;right:24px;top:24px;width:380px;max-height:85vh;
    background:#12151c;color:#f3f1ea;border-radius:14px;
    box-shadow:0 12px 40px rgba(0,0,0,.5);z-index:2147483647;
    font-family:-apple-system,BlinkMacSystemFont,"Inter",sans-serif;
    font-size:13px;overflow:hidden;display:flex;flex-direction:column;
  `;

  widget.innerHTML = `
    <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.08);flex-shrink:0">
      <div style="width:22px;height:22px;border-radius:50%;background:${PURPLE};display:flex;align-items:center;justify-content:center;font-size:12px;flex-shrink:0">🧠</div>
      <div>
        <div style="font-weight:700;font-size:13px">Problem Solver</div>
        <div style="font-size:11px;color:#a9a79c;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:260px">${title || 'Solution'}</div>
      </div>
      <button id="__solver-close__" style="margin-left:auto;background:none;border:none;color:#a9a79c;font-size:15px;cursor:pointer;flex-shrink:0;line-height:1">✕</button>
    </div>
    <div style="padding:14px;overflow-y:auto;flex:1;line-height:1.6">
      <div id="__solver-content__"></div>
    </div>
    <div style="padding:10px 14px;border-top:1px solid rgba(255,255,255,.08);flex-shrink:0;display:flex;gap:8px">
      <button id="__solver-copy__" style="flex:1;padding:8px;border-radius:7px;border:none;background:${PURPLE};color:#fff;font-size:12px;font-weight:600;cursor:pointer">📋 Copy solution</button>
      <button id="__solver-close2__" style="flex:1;padding:8px;border-radius:7px;border:none;background:rgba(255,255,255,.08);color:#f3f1ea;font-size:12px;font-weight:600;cursor:pointer">Close</button>
    </div>
  `;

  document.body.appendChild(widget);

  // Render solution with basic markdown-like formatting
  const content = widget.querySelector('#__solver-content__');
  const formatted = solution
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/`([^`]+)`/g, '<code style="background:rgba(255,255,255,.12);padding:1px 5px;border-radius:3px;font-family:monospace;font-size:12px">$1</code>')
    .replace(/```[\w]*\n?([\s\S]*?)```/g, '<pre style="background:rgba(255,255,255,.07);padding:10px;border-radius:6px;overflow-x:auto;font-family:monospace;font-size:12px;margin:8px 0;white-space:pre-wrap">$1</pre>')
    .replace(/\n/g, '<br>');
  content.innerHTML = formatted;

  widget.querySelector('#__solver-close__').addEventListener('click', () => widget.remove());
  widget.querySelector('#__solver-close2__').addEventListener('click', () => widget.remove());
  widget.querySelector('#__solver-copy__').addEventListener('click', () => {
    navigator.clipboard.writeText(solution).then(() => {
      const btn = widget.querySelector('#__solver-copy__');
      btn.textContent = '✓ Copied!';
      setTimeout(() => { btn.textContent = '📋 Copy solution'; }, 2000);
    });
  });
}

// ================================================================
// Guide injection (unchanged)
// ================================================================
function injectGuide(server, flowId) {
  document.getElementById('__guide-agent-widget__')?.remove();
  document.getElementById('__guide-agent-spotlight__')?.remove();

  const BEACON = '#c8792e';

  fetch(`${server}/api/flows/${flowId}`)
    .then(r => r.json())
    .then(flow => {
      if (flow.error) { alert('Guide Agent: ' + flow.error); return; }

      let step = 0;
      const userId = 'ext-' + Math.random().toString(36).slice(2, 8);

      const widget = document.createElement('div');
      widget.id = '__guide-agent-widget__';
      widget.style.cssText = `
        position:fixed;right:24px;bottom:24px;width:320px;
        background:#12151c;color:#f3f1ea;border-radius:14px;
        box-shadow:0 12px 40px rgba(0,0,0,.4);z-index:2147483647;
        font-family:-apple-system,BlinkMacSystemFont,"Inter",sans-serif;
        font-size:13px;overflow:hidden;
      `;
      widget.innerHTML = `
        <div style="display:flex;align-items:center;gap:10px;padding:12px 14px;border-bottom:1px solid rgba(255,255,255,.08)">
          <div style="width:22px;height:22px;border-radius:50%;background:radial-gradient(circle at 35% 30%,#f0a860,${BEACON});flex-shrink:0"></div>
          <div>
            <div style="font-weight:700;font-size:13px">Guide</div>
            <div style="font-size:11px;color:#a9a79c">${flow.name}</div>
          </div>
          <button id="__ga-close__" style="margin-left:auto;background:none;border:none;color:#a9a79c;font-size:15px;cursor:pointer;line-height:1">✕</button>
        </div>
        <div style="padding:14px">
          <div id="__ga-step-label__" style="font-size:10px;text-transform:uppercase;letter-spacing:.08em;color:${BEACON};font-weight:700;margin-bottom:6px"></div>
          <div id="__ga-text__" style="line-height:1.55;min-height:50px"></div>
          <div id="__ga-progress__" style="display:flex;gap:5px;margin:12px 0 4px"></div>
          <div style="display:flex;gap:8px;margin-top:12px">
            <button id="__ga-stuck__" style="flex:1;padding:8px;border-radius:7px;border:none;background:rgba(255,255,255,.08);color:#f3f1ea;font-size:12px;font-weight:600;cursor:pointer">I'm stuck</button>
            <button id="__ga-next__" style="flex:1;padding:8px;border-radius:7px;border:none;background:${BEACON};color:#1c1200;font-size:12px;font-weight:600;cursor:pointer">Next step</button>
          </div>
        </div>
      `;
      document.body.appendChild(widget);

      const stepLabel = widget.querySelector('#__ga-step-label__');
      const stepText  = widget.querySelector('#__ga-text__');
      const progress  = widget.querySelector('#__ga-progress__');
      const nextBtn   = widget.querySelector('#__ga-next__');
      const stuckBtn  = widget.querySelector('#__ga-stuck__');
      let spotlight   = null;

      function clearSpotlight() { spotlight?.remove(); spotlight = null; }
      function paintSpotlight(el) {
        clearSpotlight();
        const r = el.getBoundingClientRect(), p = 8;
        spotlight = document.createElement('div');
        spotlight.id = '__guide-agent-spotlight__';
        spotlight.style.cssText = `
          position:fixed;border-radius:8px;pointer-events:none;z-index:2147483646;
          box-shadow:0 0 0 4px ${BEACON},0 0 0 9999px rgba(18,21,28,.45);
          left:${r.left-p}px;top:${r.top-p}px;
          width:${r.width+p*2}px;height:${r.height+p*2}px;transition:all .3s ease;
        `;
        document.body.appendChild(spotlight);
      }

      function logEvent(type, field) {
        fetch(`${server}/api/events`, {
          method:'POST', headers:{'Content-Type':'application/json'},
          body: JSON.stringify({ userId, flowId, stepIndex: step, type, field }),
        }).catch(() => {});
      }

      function renderStep() {
        clearSpotlight();
        const s = flow.steps[step];
        if (s.selector) {
          const el = document.querySelector(s.selector);
          if (el) { el.scrollIntoView({behavior:'smooth',block:'center'}); setTimeout(() => paintSpotlight(el), 300); }
        }
        stepLabel.textContent = `Step ${step+1} of ${flow.steps.length}`;
        stepText.textContent  = s.instructions;
        nextBtn.textContent   = step === flow.steps.length-1 ? 'Finish' : 'Next step';
        progress.innerHTML    = flow.steps.map((_,i) =>
          `<i style="flex:1;height:3px;border-radius:3px;background:${i<=step?BEACON:'rgba(255,255,255,.12)'}"></i>`
        ).join('');
        logEvent('view', s.field);
      }

      nextBtn.addEventListener('click', () => {
        if (step===flow.steps.length-1) { logEvent('complete',null); clearSpotlight(); widget.remove(); return; }
        step++; renderStep();
      });
      widget.querySelector('#__ga-close__').addEventListener('click', () => { clearSpotlight(); widget.remove(); });
      stuckBtn.addEventListener('click', async () => {
        const s=flow.steps[step], el=s.selector?document.querySelector(s.selector):null;
        const currentValue=el?(el.value||el.textContent||null):null;
        stepText.style.fontStyle='italic'; stepText.style.color='#a9a79c';
        stepText.textContent='Thinking…'; stuckBtn.disabled=true; nextBtn.disabled=true;
        try {
          const res=await fetch(`${server}/api/agent/assist`,{method:'POST',headers:{'Content-Type':'application/json'},
            body:JSON.stringify({flowId,stepIndex:step,currentValue,userId})});
          const data=await res.json();
          stepText.style.fontStyle=''; stepText.style.color='';
          stepText.textContent=data.text||data.error||'No response.';
        } catch { stepText.style.fontStyle=''; stepText.style.color=''; stepText.textContent='Could not reach the guide server.'; }
        finally { stuckBtn.disabled=false; nextBtn.disabled=false; }
      });
      renderStep();
    })
    .catch(err => alert(`Guide Agent: ${err.message}`));
}
