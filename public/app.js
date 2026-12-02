function toggleLightDarkTheme() {
  const root = document.documentElement;
  const next = root.getAttribute('data-theme') === 'light' ? 'dark' : 'light';
  root.setAttribute('data-theme', next);
  const btn = document.getElementById('themeToggleBtn');
  if (btn) btn.textContent = next === 'light' ? '🌙 Dark Mode' : '☀️ Light Mode';
}

let STATE = { bounties: { items: [] }, communications: { logs: [] }, thermals: {}, clonedRepos: [], thunderbirdRecent: [] };
let CURRENT_FILTER = 'all';

function esc(s) {
  return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

async function loadState() {
  let res;
  try {
    res = await fetch('/api/state');
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    STATE = await res.json();
  } catch (e) {
    // API offline: keep the last good state and surface it instead of
    // throwing an uncaught rejection on page load.
    console.warn('zoth-bounty API offline:', e.message);
    const el = document.getElementById('thermalStatus');
    if (el) el.textContent = 'API OFFLINE — start the bounty daemon';
    return;
  }
  render();
}

function setFilter(f) {
  CURRENT_FILTER = f;
  document.querySelectorAll('.tab-btn').forEach(b => b.classList.remove('active'));
  const btn = document.getElementById('tab-' + f);
  if (btn) btn.classList.add('active');
  render();
}

async function moveItem(id, category) {
  await fetch('/api/bounties/move', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, category })
  });
  await loadState();
}

async function runRepoScan() {
  const repo = document.getElementById('repoSelect').value;
  const out = document.getElementById('scanOutput');
  out.textContent = 'Running low-CPU static audit (nice -n 19) on ' + repo + '...';
  const res = await fetch('/api/scan-repo', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ repo })
  });
  const data = await res.json();
  if (!data.ok) {
    out.textContent = 'BLOCKED: ' + data.reason;
  } else {
    out.textContent = `[Repo: ${data.repo} | Temp: ${data.thermalsAtScan} | Hits: ${data.hitCount}]\n\n` +
      (data.hits.length ? data.hits.join('\n') : '0 unguarded sink patterns triggered — repository clean on initial static pass.');
  }
  await loadState();
}

function openModal(id) { document.getElementById(id).classList.add('open'); }
function closeModal(id) { document.getElementById(id).classList.remove('open'); }

async function submitBounty() {
  const payload = {
    category: document.getElementById('bCategory').value,
    title: document.getElementById('bTitle').value,
    target: document.getElementById('bTarget').value,
    severity: document.getElementById('bSeverity').value,
    cwe: document.getElementById('bCwe').value,
    files: document.getElementById('bFiles').value,
    summary: document.getElementById('bSummary').value,
    whySolid: document.getElementById('bWhySolid').value,
    remediation: document.getElementById('bRemediation').value
  };
  await fetch('/api/bounties', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  closeModal('bountyModal');
  await loadState();
}

async function submitComm() {
  const payload = {
    direction: document.getElementById('cDirection').value,
    channel: document.getElementById('cChannel').value,
    recipient: document.getElementById('cRecipient').value,
    subject: document.getElementById('cSubject').value,
    status: document.getElementById('cStatus').value,
    relatedBountyId: document.getElementById('cBountyId').value,
    summary: document.getElementById('cSummary').value
  };
  await fetch('/api/communications', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  closeModal('commModal');
  await loadState();
}

function render() {
  const items = (STATE.bounties && STATE.bounties.items) || [];
  const comms = (STATE.communications && STATE.communications.logs) || [];
  const t = STATE.thermals || {};

  document.getElementById('thermalTemp').textContent = `CPU: ${t.cpuTempC || 46}°C`;
  document.getElementById('thermalFan').textContent = `Fan: ${t.fanRpm || 2500} RPM`;
  document.getElementById('thermalLoad').textContent = `Load: ${(t.loadAvg || [0,0,0]).join(', ')}`;
  document.getElementById('thermalStatus').textContent = t.status || 'COOL (OPTIMAL)';

  const countBy = c => items.filter(i => i.category === c).length;
  document.getElementById('count-pending').textContent = countBy('pending');
  document.getElementById('count-ongoing').textContent = countBy('ongoing');
  document.getElementById('count-completed').textContent = countBy('completed');
  document.getElementById('count-possible').textContent = countBy('possible');
  document.getElementById('count-comms').textContent = comms.length;

  const repoSel = document.getElementById('repoSelect');
  if (repoSel.options.length === 0 && STATE.clonedRepos) {
    repoSel.innerHTML = STATE.clonedRepos.map(r => `<option value="${esc(r)}">${esc(r)}</option>`).join('');
  }

  const mainList = document.getElementById('mainList');
  if (CURRENT_FILTER === 'comms') {
    mainList.innerHTML = comms.map(c => `
      <div class="bounty-card">
        <div class="bounty-header">
          <span class="cat-tag ${c.direction === 'OUTBOUND' ? 'cat-ongoing' : 'cat-completed'}">${esc(c.direction)} · ${esc(c.id)}</span>
          <span class="badge">${esc(c.timestamp)}</span>
        </div>
        <div class="bounty-title">${esc(c.subject)}</div>
        <div class="meta-row">
          <span class="meta-chip">Channel: ${esc(c.channel)}</span>
          <span class="meta-chip">Counterparty: ${esc(c.recipient)}</span>
          <span class="meta-chip">Status: ${esc(c.status)}</span>
          ${c.relatedBountyId ? `<span class="meta-chip">Bounty: ${esc(c.relatedBountyId)}</span>` : ''}
        </div>
        <div class="section-box">
          <strong>Communication Details & Reference (${esc(c.referenceId)})</strong>
          ${esc(c.summary)}
        </div>
      </div>
    `).join('');
  } else {
    const filtered = CURRENT_FILTER === 'all' ? items : items.filter(i => i.category === CURRENT_FILTER);
    mainList.innerHTML = filtered.map(item => `
      <div class="bounty-card" style="max-width:100%; overflow-x:hidden;">
        <div class="bounty-header">
          <div style="display:flex; gap:8px; align-items:center; flex-wrap:wrap;">
            <span class="cat-tag cat-${esc(item.category)}">${esc(item.category)}</span>
            <span class="badge">${esc(item.id)}</span>
            <span class="badge" style="word-break:break-all;">${esc(item.target)}</span>
          </div>
          <span class="badge">${esc(item.severity)} · ${esc(item.cwe)}</span>
        </div>
        <div class="bounty-title">${esc(item.title)}</div>
        <div class="meta-row">
          <span class="meta-chip">Program: ${esc(item.program)}</span>
          <span class="meta-chip">Gate: ${esc(item.confidence)}</span>
          ${(item.files || []).map(f => `<span class="meta-chip">${esc(f)}</span>`).join('')}
        </div>
        <div class="section-box">
          <strong>Technical Root Cause & Code Analysis</strong>
          ${esc(item.summary)}
        </div>
        <div class="section-box">
          <strong>Triager Skepticism Verification (Why Worth Sharing / Or Why Held Back)</strong>
          ${esc(item.whySolid)}
        </div>
        <div class="section-box">
          <strong>Defensive Remediation Patch</strong>
          ${esc(item.remediation)}
        </div>
        <div class="card-footer">
          <span style="color:var(--muted); font-family:'JetBrains Mono',monospace;">Disclosure: ${esc(item.disclosedVia)}</span>
          <div class="move-group">
            <span style="color:var(--muted);">Move to:</span>
            <button class="mini-btn" data-action="move" data-id="${esc(item.id)}" data-cat="ongoing">Ongoing</button>
            <button class="mini-btn" data-action="move" data-id="${esc(item.id)}" data-cat="pending">Pending</button>
            <button class="mini-btn" data-action="move" data-id="${esc(item.id)}" data-cat="completed">Completed</button>
            <button class="mini-btn" data-action="move" data-id="${esc(item.id)}" data-cat="possible">Possible</button>
          </div>
        </div>
      </div>
    `).join('');
  }

  document.getElementById('sideComms').innerHTML = comms.slice(0, 5).map(c => `
    <div class="comm-item">
      <div class="comm-meta">${esc(c.direction)} · ${esc(c.recipient)}</div>
      <div class="comm-subj">${esc(c.subject)}</div>
      <div class="comm-status">${esc(c.status)}</div>
      <div style="color:var(--muted); font-size:0.78rem;">${esc(c.summary)}</div>
    </div>
  `).join('');

  const tb = STATE.thunderbirdRecent || [];
  document.getElementById('tbFeed').innerHTML = tb.slice(0, 6).map(m => `
    <div class="comm-item">
      <div class="comm-meta">${esc(m.date)} · ${esc(m.from)}</div>
      <div class="comm-subj">${esc(m.subject)}</div>
    </div>
  `).join('') || '<div style="color:var(--muted); font-size:0.8rem;">No matching Thunderbird rows.</div>';
}

loadState().finally(() => { try { applyBountyViewFromURL(); } catch (e) { /* default All view already rendered */ } });
setInterval(loadState, 30000);

// Shareable view links (?view=). Prefill only — pure client-side view state.
function buildBountyLink() {
  const q = (typeof BountyShare !== 'undefined') ? BountyShare.buildBountyQuery(CURRENT_FILTER) : '';
  return window.location.origin + window.location.pathname + q;
}
function applyBountyViewFromURL() {
  if (window.__bountyViewConsumed || typeof BountyShare === 'undefined') return;
  window.__bountyViewConsumed = true;
  const v = BountyShare.parseBountyView(window.location.search || '');
  if (v && v.view) setFilter(v.view);
}
function fallbackCopyBountyLink(link, done) {
  try {
    const ta = document.createElement('textarea');
    ta.value = link;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  } catch (e) { /* clipboard unavailable; link still built */ }
  if (done) done();
}
document.addEventListener('click', (e) => {
  const btn = e.target && e.target.closest ? e.target.closest('#btn-copy-view') : null;
  if (!btn) return;
  const link = buildBountyLink();
  const done = () => {
    const orig = btn.textContent;
    btn.textContent = '✓ View link copied';
    setTimeout(() => { btn.textContent = orig; }, 1600);
  };
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(link).then(done).catch(() => fallbackCopyBountyLink(link, done));
  } else {
    fallbackCopyBountyLink(link, done);
  }
});

// Delegated UI actions (replaces all inline onclick handlers).
document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-action]');
  if (!el) return;
  const action = el.dataset.action;
  if (action === 'filter') setFilter(el.dataset.filter);
  else if (action === 'theme') toggleLightDarkTheme();
  else if (action === 'open-modal') openModal(el.dataset.modal);
  else if (action === 'close-modal') closeModal(el.dataset.modal);
  else if (action === 'scan') runRepoScan();
  else if (action === 'submit-bounty') submitBounty();
  else if (action === 'submit-comm') submitComm();
  else if (action === 'move') moveItem(el.dataset.id, el.dataset.cat);
  else if (action === 'copy-tip') {
    const tip = el.dataset.tip || '';
    if (navigator.clipboard) navigator.clipboard.writeText(tip).catch(function () {});
    el.textContent = '\u2713 Copied: GG2eQbVh...dXoK';
  }
});
