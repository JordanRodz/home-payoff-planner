# Invest vs. Pay Down, Refinance Calculator & URL Sharing — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add three features to the home-payoff-planner: an Invest vs. Pay Down panel in the Payoff tab, a new Refi tab with break-even analysis, and a URL-based share button in the header.

**Architecture:** All code lives in four existing files (index.html, app.js, style.css, config.js) with no new files or dependencies. Features are built in sequence — invest first (contained, no layout change), refi second (new tab), URL sharing last (serializes all new state). Each feature is verified in a local browser before the next begins.

**Tech Stack:** Vanilla HTML/CSS/JS, Chart.js 4.4.1 (already loaded via CDN), GitHub Pages static hosting.

> **Note on testing:** This app has no test framework. Verification steps open the HTML file directly in a browser (`file://` or a local server) and check behavior manually. Console logging is used to verify pure math functions.

---

## File Map

| File | What changes |
|------|-------------|
| `config.js` | Add `investReturnRate: 7` to `defaults`; no new colors needed |
| `index.html` | Invest section + chart in Payoff tab; Refi tab panel + button; share button in header; toast div |
| `app.js` | New state fields; 3 new chart instances; 5 new calc functions; 5 new render functions; URL encode/decode; updated `saveState`, `loadState`, `updateAll`, `switchTab`, `renderPayoffTab`, `init` |
| `style.css` | Invest section; 5-tab bar layout; Refi form; share button; toast |

---

## FEATURE 1 — Invest vs. Pay Down

---

### Task 1: Add invest return-rate to config and state

**Files:**
- Modify: `config.js`
- Modify: `app.js` (state initialization only)

- [ ] **Step 1: Add `investReturnRate` default to `config.js`**

  Open `config.js`. In the `defaults` block, add the new key after `currentAge`:

  ```js
  currentAge:         22,       // years
  investReturnRate:   7,        // percent — default assumed annual investment return
  ```

- [ ] **Step 2: Add `investReturnRate` and `investChart` to `app.js`**

  In `app.js`, find the chart instance declarations at the top (lines 4-6):
  ```js
  let amortChart  = null;
  let payoffChart = null;
  let saveTimer   = null;
  ```
  Add `investChart` and (for later) `refiChart`:
  ```js
  let amortChart  = null;
  let payoffChart = null;
  let investChart = null;
  let refiChart   = null;
  let saveTimer   = null;
  ```

  Then find the `payoff` block inside the `state` const (around line 34) and add `investReturnRate`:
  ```js
  payoff: {
    activeScenario:  0,
    biweekly:        false,
    extraPrincipal:  0,
    lumpSums:        [],
    lumpSumCounter:  0,
    investReturnRate: CONFIG.defaults.investReturnRate,
  },
  ```

  Then find the `state` const block and add `refi` after `compare`:
  ```js
  refi: {
    sourceScenario:    null,
    currentBalance:    0,
    currentTermMonths: 360,
    currentRate:       0,
    newRate:           0,
    newTermYears:      30,
    closingCosts:      0,
  },
  ```

- [ ] **Step 3: Verify in browser console**

  Open `index.html` in a browser. Open DevTools console and run:
  ```js
  console.log(state.payoff.investReturnRate); // expected: 7
  console.log(state.refi.newTermYears);       // expected: 30
  ```

- [ ] **Step 4: Commit**
  ```
  git add config.js app.js
  git commit -m "feat: add investReturnRate and refi state scaffolding"
  ```

---

### Task 2: `calcInvestVsPayDown()` — pure math function

**Files:**
- Modify: `app.js` (add function after `calcRateSensitivity`)

- [ ] **Step 1: Add `calcInvestVsPayDown` after `calcRateSensitivity` in `app.js`**

  ```js
  function calcInvestVsPayDown(sc, payoff, returnRate) {
    const loan = calcLoanAmount(sc);
    if (!loan || !sc.interestRate) return null;

    const r  = returnRate / 100 / 12;
    const pi = calcMonthlyPI(loan, sc.interestRate, sc.loanTerm);
    const biweeklyExtra = payoff.biweekly ? pi / 12 : 0;
    const monthlyExtra  = (payoff.extraPrincipal || 0) + biweeklyExtra;

    const { schedule: stdSched } = calcAmortization(sc);
    const accelSched = calcAcceleratedAmortization(sc, payoff);
    const totalMonths = stdSched.length;

    // Build lump-sum lookup keyed by "year-month"
    const lumpLookup = {};
    (payoff.lumpSums || []).filter(l => l.amount > 0).forEach(l => {
      const key = l.year + '-' + l.month;
      lumpLookup[key] = (lumpLookup[key] || 0) + l.amount;
    });

    let portfolio = 0;
    const investData  = [];
    const paydownData = [];

    for (let i = 0; i < totalMonths; i++) {
      const { year, month } = stdSched[i];

      // Lump sums go into the portfolio this month (invest track)
      const lk = year + '-' + month;
      if (lumpLookup[lk]) portfolio += lumpLookup[lk];

      // Compound then contribute extra monthly amount
      portfolio = portfolio * (1 + r) + monthlyExtra;

      // Cumulative interest saved = standard cumInterest − accelerated cumInterest
      const accelInterest = i < accelSched.length
        ? accelSched[i].cumInterest
        : accelSched[accelSched.length - 1].cumInterest;
      const intSaved = stdSched[i].cumInterest - accelInterest;

      investData.push(Math.round(portfolio));
      paydownData.push(Math.round(intSaved));
    }

    // Find first month where invest pulls ahead of paydown
    let breakEvenMonth = null;
    for (let i = 0; i < totalMonths; i++) {
      if (investData[i] >= paydownData[i]) { breakEvenMonth = i; break; }
    }

    const earlyPayoffMonth = Math.min(accelSched.length - 1, totalMonths - 1);
    return {
      investData,
      paydownData,
      labels: stdSched.map(e => fmtDate(e.year, e.month)),
      earlyPayoffMonth,
      earlyPayoffInvest: investData[earlyPayoffMonth],
      earlyPayoffSaved:  paydownData[earlyPayoffMonth],
      termEndInvest: investData[totalMonths - 1],
      termEndSaved:  paydownData[totalMonths - 1],
      breakEvenMonth,
      accelMonths: accelSched.length,
      termMonths:  totalMonths,
    };
  }
  ```

- [ ] **Step 2: Verify in browser console**

  Open the app, fill in a home price ($500,000), 20% down, 30yr, 6.75%. Enable Option B (extra principal) with $500/month. Then in console:
  ```js
  const sc = state.scenarios[0];
  const d = calcInvestVsPayDown(sc, state.payoff, 7);
  console.log('termEndInvest:', d.termEndInvest);   // should be a large positive number
  console.log('termEndSaved:', d.termEndSaved);      // should also be a large positive number
  console.log('earlyPayoffMonth:', d.earlyPayoffMonth); // should be < 360
  console.log('breakEvenMonth:', d.breakEvenMonth);  // null if paydown always wins, or a month index
  ```
  Expected: both numbers are >0; earlyPayoffMonth is significantly less than 360 with $500/mo extra.

- [ ] **Step 3: Commit**
  ```
  git add app.js
  git commit -m "feat: add calcInvestVsPayDown math function"
  ```

---

### Task 3: Invest section HTML in Payoff tab

**Files:**
- Modify: `index.html`

- [ ] **Step 1: Add invest section after the payoff chart canvas in `index.html`**

  Find the closing `</div>` of the payoff chart card (the `<div class="card chart-card">` containing `#payoff-chart`). After it, add:

  ```html
  <div class="section-header">
    <h2 class="section-title">Invest vs. Pay Down</h2>
    <p class="section-desc">Compare paying extra principal against investing that money instead</p>
  </div>
  <div id="invest-section"></div>
  <div class="card chart-card" id="invest-chart-card" hidden>
    <canvas id="invest-chart" aria-label="Chart comparing investment portfolio growth vs. interest saved from early payoff"></canvas>
  </div>
  ```

- [ ] **Step 2: Verify HTML loads without errors**

  Open `index.html` in browser. Open DevTools console — no errors. Switch to Payoff tab — the section header "Invest vs. Pay Down" should be visible below the payoff chart area. The invest chart card should be hidden.

- [ ] **Step 3: Commit**
  ```
  git add index.html
  git commit -m "feat: add invest vs pay-down section HTML to Payoff tab"
  ```

---

### Task 4: `renderInvestSection()` and `renderInvestChart()` — render functions

**Files:**
- Modify: `app.js`

- [ ] **Step 1: Add `renderInvestSection` and `renderInvestChart` functions after `renderPayoffChart` in `app.js`**

  ```js
  function renderInvestSection() {
    const section   = qs('#invest-section');
    const chartCard = qs('#invest-chart-card');
    if (!section) return;

    const noData = msg => {
      section.innerHTML = `<div class="card"><div class="payoff-no-data">${msg}</div></div>`;
      if (chartCard) chartCard.hidden = true;
      if (investChart) { investChart.destroy(); investChart = null; }
    };

    if (!anyPrepaymentActive()) {
      return noData('Enable a prepayment option above to see this comparison.');
    }

    const sc   = state.scenarios[state.payoff.activeScenario];
    const loan = calcLoanAmount(sc);
    if (!loan || !sc.interestRate) {
      return noData('Enter home price &amp; rate in the Calculator tab first.');
    }

    const returnRate = state.payoff.investReturnRate || 7;
    const data = calcInvestVsPayDown(sc, state.payoff, returnRate);
    if (!data) return noData('Unable to calculate — check your inputs.');

    const earlyDate = data.labels[data.earlyPayoffMonth] || '—';
    const termLabel = sc.loanTerm + '-year term end';
    const winning   = data.termEndInvest > data.termEndSaved;
    const diff      = Math.abs(data.termEndInvest - data.termEndSaved);
    const verdict   = winning
      ? `Investing at ${returnRate}% outperforms by ${fmt$(diff)} at ${termLabel}`
      : `Paying down saves ${fmt$(diff)} more than investing at ${returnRate}% at ${termLabel}`;

    section.innerHTML = `
      <div class="card">
        <div class="invest-rate-row">
          <label class="field-label" for="invest-rate-input">Assumed annual return</label>
          <div class="input-suffix-wrap invest-rate-wrap">
            <input type="number" id="invest-rate-input" class="input-field invest-rate-field"
                   inputmode="numeric" min="1" max="20" value="${returnRate}" autocomplete="off"
                   aria-label="Assumed annual investment return percentage">
            <span class="input-suffix">%</span>
          </div>
        </div>
        <div class="invest-stats">
          <div class="invest-stat-group">
            <div class="invest-stat-period">At early payoff &mdash; ${earlyDate}</div>
            <div class="invest-stat-row">
              <span>Interest saved</span>
              <span class="invest-stat-val navy">${fmt$(data.earlyPayoffSaved)}</span>
            </div>
            <div class="invest-stat-row">
              <span>Portfolio value</span>
              <span class="invest-stat-val green">${fmt$(data.earlyPayoffInvest)}</span>
            </div>
          </div>
          <div class="invest-stat-group">
            <div class="invest-stat-period">At ${termLabel}</div>
            <div class="invest-stat-row">
              <span>Interest saved</span>
              <span class="invest-stat-val navy">${fmt$(data.termEndSaved)}</span>
            </div>
            <div class="invest-stat-row">
              <span>Portfolio value</span>
              <span class="invest-stat-val green">${fmt$(data.termEndInvest)}</span>
            </div>
          </div>
        </div>
        <div class="invest-verdict ${winning ? 'invest-verdict--invest' : 'invest-verdict--paydown'}">${verdict}</div>
      </div>`;

    // Wire rate input: round to whole number on blur or Enter
    const rateInput = qs('#invest-rate-input');
    rateInput.addEventListener('blur', () => {
      const val = Math.max(1, Math.min(20, Math.round(parseFloat(rateInput.value) || 7)));
      rateInput.value = val;
      state.payoff.investReturnRate = val;
      renderInvestSection();
      saveState();
    });
    rateInput.addEventListener('keydown', e => { if (e.key === 'Enter') rateInput.blur(); });

    if (chartCard) chartCard.hidden = false;
    renderInvestChart(data);
  }

  function renderInvestChart(data) {
    const canvas = qs('#invest-chart');
    if (!canvas) return;
    if (investChart) { investChart.destroy(); investChart = null; }
    if (!data) return;

    const step = Math.max(1, Math.floor(data.labels.length / 60));
    const labels = [], iData = [], pData = [];
    data.labels.forEach((l, i) => {
      if (i % step !== 0 && i !== data.labels.length - 1) return;
      labels.push(l);
      iData.push(data.investData[i]);
      pData.push(data.paydownData[i]);
    });

    // Custom plugin to draw break-even dashed vertical line
    const breakEvenPlugin = {
      id: 'investBreakEven',
      afterDraw(chart) {
        if (data.breakEvenMonth === null) return;
        const tickIdx = Math.round(data.breakEvenMonth / step);
        if (tickIdx >= labels.length) return;
        const x = chart.scales.x.getPixelForTick(tickIdx);
        const { top, bottom } = chart.chartArea;
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        ctx.restore();
      },
    };

    const C = CONFIG.colors;
    investChart = new Chart(canvas, {
      type: 'line',
      data: { labels, datasets: [
        { label: 'Portfolio (invest)',       data: iData, borderColor: C.accelLine,    backgroundColor: 'rgba(5,150,105,0.06)',  borderWidth: 2.5, pointRadius: 0, fill: true, tension: 0.3 },
        { label: 'Interest Saved (pay down)', data: pData, borderColor: C.principalLine, backgroundColor: 'rgba(27,58,92,0.06)', borderWidth: 2,   pointRadius: 0, fill: true, tension: 0.3 },
      ]},
      plugins: [breakEvenPlugin],
      options: {
        responsive: true, maintainAspectRatio: true,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 12 }, color: C.chartText } },
          tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmt$(ctx.raw)}` } },
        },
        scales: {
          x: { ticks: { color: C.chartText, font: { size: 11 }, maxTicksLimit: 8 }, grid: { color: C.chartGrid } },
          y: { min: 0, ticks: { color: C.chartText, font: { size: 11 }, callback: v => '$' + (v/1000).toFixed(0) + 'k' }, grid: { color: C.chartGrid } },
        },
      },
    });
  }
  ```

- [ ] **Step 2: Verify functions exist in console**
  ```js
  console.log(typeof renderInvestSection); // expected: "function"
  console.log(typeof renderInvestChart);   // expected: "function"
  ```

- [ ] **Step 3: Commit**
  ```
  git add app.js
  git commit -m "feat: add renderInvestSection and renderInvestChart functions"
  ```

---

### Task 5: Hook invest rendering into Payoff tab + add CSS

**Files:**
- Modify: `app.js`
- Modify: `style.css`

- [ ] **Step 1: Call `renderInvestSection()` from `renderPayoffTab()` in `app.js`**

  Find `renderPayoffTab()`. At the very end of the function (after `renderPayoffChart()`), add:
  ```js
  renderInvestSection();
  ```

  Also find every place that calls `renderPayoffOutputs()` and/or `renderPayoffChart()` together (option toggles, lump sum handlers). After each such pair, add `renderInvestSection()`. The four places are:
  1. Option A toggle handler (biweekly): add `renderInvestSection();` after `renderPayoffChart(); saveState();`
  2. Option B toggle handler: add `renderInvestSection();` after `renderPayoffChart(); saveState();`
  3. `#extra-principal-input` input handler: add after `renderPayoffChart(); saveState();`
  4. `#add-lump-sum-btn` click handler: `renderInvestSection();` is not needed here since lump sum list render triggers payoff renders. Actually for lump sum changes, renderInvestSection is called when renderPayoffTab runs. Add it to `renderLumpSumList`'s inner handlers: after each `renderPayoffChart(); saveState();` call in the amount/month/year change handlers and the remove handler.

  Specifically in `renderLumpSumList()`, the `amtEl` listener calls `renderPayoffOutputs(); renderPayoffChart(); saveState();` — add `renderInvestSection();` after each such group.

- [ ] **Step 2: Add invest section styles to `style.css`**

  Append to the end of `style.css`:
  ```css
  /* ── Invest vs. Pay Down section ─────────────────────────── */
  .invest-rate-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 20px;
    gap: 12px;
  }

  .invest-rate-wrap {
    width: 100px;
    flex-shrink: 0;
  }

  .invest-rate-field {
    width: 100%;
  }

  .invest-stats {
    display: flex;
    flex-direction: column;
    gap: 16px;
    margin-bottom: 20px;
  }

  .invest-stat-group {
    border: 1px solid #E2E8F0;
    border-radius: 10px;
    padding: 12px 14px;
  }

  .invest-stat-period {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #64748B;
    margin-bottom: 10px;
  }

  .invest-stat-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 5px 0;
    font-size: 0.9rem;
    color: #374151;
  }

  .invest-stat-val {
    font-weight: 700;
  }

  .invest-stat-val.navy  { color: #1B3A5C; }
  .invest-stat-val.green { color: #059669; }

  .invest-verdict {
    font-size: 0.9rem;
    font-weight: 600;
    padding: 12px 14px;
    border-radius: 10px;
    line-height: 1.4;
  }

  .invest-verdict--invest   { background: rgba(5,150,105,0.08);  color: #065F46; }
  .invest-verdict--paydown  { background: rgba(27,58,92,0.08);   color: #1B3A5C; }
  ```

- [ ] **Step 3: Verify end-to-end in browser**

  1. Open the app. Fill in home price $500,000, 20% down, 30yr, 6.75%.
  2. Go to Payoff tab. No prepayment enabled — invest section shows "Enable a prepayment option above..."
  3. Enable Option B, set extra principal to $500. The invest section renders with two stat groups and a verdict.
  4. Change the return rate to 10, press Enter. Stats update. Change to 5, stats update again.
  5. Disable Option B. Section goes back to empty state.
  6. Enable Option A (biweekly). Section renders again.
  7. The chart renders with two lines (green = portfolio, navy = interest saved).

- [ ] **Step 4: Commit**
  ```
  git add app.js style.css
  git commit -m "feat: wire invest section into payoff tab render + CSS"
  ```

---

## FEATURE 2 — Refinance Calculator

---

### Task 6: `calcRemainingBalanceAtToday()` and `calcRefi()` — math functions

**Files:**
- Modify: `app.js` (add after `calcInvestVsPayDown`)

- [ ] **Step 1: Add `calcRemainingBalanceAtToday`**

  ```js
  function calcRemainingBalanceAtToday(sc) {
    const loan = calcLoanAmount(sc);
    if (!loan || !sc.interestRate) return { balance: 0, remainingMonths: sc.loanTerm * 12 };

    // If loan hasn't started yet, return full balance
    if (sc.startYear > CURRENT_YEAR || (sc.startYear === CURRENT_YEAR && sc.startMonth > CURRENT_MONTH)) {
      return { balance: loan, remainingMonths: sc.loanTerm * 12 };
    }

    const { schedule } = calcAmortization(sc);
    const entry = schedule.find(e => e.year === CURRENT_YEAR && e.month === CURRENT_MONTH);
    if (!entry) {
      // Past the end of the loan
      return { balance: 0, remainingMonths: 0 };
    }
    const remainingMonths = schedule.length - entry.i;
    return { balance: Math.round(entry.balance), remainingMonths };
  }
  ```

- [ ] **Step 2: Add `calcRefi`**

  ```js
  function calcRefi(refi) {
    const { currentBalance, currentTermMonths, currentRate, newRate, newTermYears, closingCosts } = refi;
    const costs = closingCosts || 0;

    if (!currentBalance || currentBalance <= 0) return null;
    if (!currentRate || currentRate <= 0)       return null;
    if (!newRate || newRate <= 0)               return null;
    if (!newTermYears || newTermYears <= 0)     return null;
    if (!currentTermMonths || currentTermMonths <= 0) return null;

    if (newRate >= currentRate) return { error: 'rate_not_lower' };

    const currentPI = calcMonthlyPI(currentBalance, currentRate, currentTermMonths / 12);
    const newPI     = calcMonthlyPI(currentBalance, newRate, newTermYears);
    const monthlySavings = currentPI - newPI;

    if (monthlySavings <= 0) return { error: 'no_savings' };

    const breakEvenMonths = costs > 0 ? Math.ceil(costs / monthlySavings) : 0;

    // Break-even calendar date
    let beMonth = CURRENT_MONTH + breakEvenMonths;
    let beYear  = CURRENT_YEAR + Math.floor((beMonth - 1) / 12);
    beMonth     = ((beMonth - 1) % 12) + 1;

    // Compute total interest for current remaining loan
    let curInterest = 0, bal1 = currentBalance, r1 = currentRate / 100 / 12;
    for (let i = 0; i < currentTermMonths && bal1 > 0.005; i++) {
      const int = bal1 * r1;
      bal1 = Math.max(bal1 - (currentPI - int), 0);
      curInterest += int;
    }

    // Compute total interest for new loan
    const n2 = newTermYears * 12;
    let newInterest = 0, bal2 = currentBalance, r2 = newRate / 100 / 12;
    for (let i = 0; i < n2 && bal2 > 0.005; i++) {
      const int = bal2 * r2;
      bal2 = Math.max(bal2 - (newPI - int), 0);
      newInterest += int;
    }

    // Payoff dates relative to today
    const addMonths = m => {
      const total = CURRENT_MONTH + m - 1;
      return { year: CURRENT_YEAR + Math.floor(total / 12), month: total % 12 + 1 };
    };
    const currentPayoffDate = addMonths(currentTermMonths);
    const newPayoffDate     = addMonths(n2);

    const netSavings = Math.round((curInterest - newInterest) - costs);

    // Cumulative savings chart: starts at -costs, grows by monthlySavings/month
    const chartMonths = Math.max(currentTermMonths, n2);
    const cumulativeSavings = [];
    for (let i = 1; i <= chartMonths; i++) {
      cumulativeSavings.push(Math.round(-costs + i * monthlySavings));
    }

    return {
      currentPI: Math.round(currentPI * 100) / 100,
      newPI:     Math.round(newPI * 100) / 100,
      monthlySavings: Math.round(monthlySavings * 100) / 100,
      breakEvenMonths,
      breakEvenDate: { year: beYear, month: beMonth },
      currentInterest: Math.round(curInterest),
      newInterest:     Math.round(newInterest),
      currentPayoffDate,
      newPayoffDate,
      netSavings,
      cumulativeSavings,
      currentLifetimeCost: Math.round(currentBalance + curInterest),
      newLifetimeCost:     Math.round(currentBalance + newInterest + costs),
      chartMonths,
    };
  }
  ```

- [ ] **Step 3: Verify in browser console**

  Open the app, fill in $500k home, 20% down, 6.75%, 30yr, start May 2026. Then in console:
  ```js
  // Test calcRemainingBalanceAtToday
  const sc = state.scenarios[0];
  const rem = calcRemainingBalanceAtToday(sc);
  console.log(rem.balance);          // ~400000 (loan just started)
  console.log(rem.remainingMonths);  // ~360

  // Test calcRefi
  const r = calcRefi({
    currentBalance: 400000, currentTermMonths: 360, currentRate: 6.75,
    newRate: 5.75, newTermYears: 30, closingCosts: 8000
  });
  console.log(r.monthlySavings);    // should be ~$240/mo
  console.log(r.breakEvenMonths);   // should be ~34 months
  console.log(r.netSavings);        // should be large positive number
  ```

- [ ] **Step 4: Commit**
  ```
  git add app.js
  git commit -m "feat: add calcRemainingBalanceAtToday and calcRefi math functions"
  ```

---

### Task 7: Refi tab HTML — panel and tab button

**Files:**
- Modify: `index.html`

- [ ] **Step 1: Add Refi tab panel to `index.html`**

  After the closing `</section>` of the Compare tab panel (`id="tab-compare"`), add:

  ```html
  <!-- ══════════════════════════════════════════════════════════
       TAB 5 — REFI
  ══════════════════════════════════════════════════════════ -->
  <section class="tab-panel" id="tab-refi" role="tabpanel" aria-labelledby="tab-btn-refi" hidden>

    <!-- Scenario loader -->
    <div class="section-header">
      <h2 class="section-title">Current Loan</h2>
      <p class="section-desc">Load from a scenario or enter values manually</p>
    </div>
    <div class="card">
      <div class="refi-scenario-loader" id="refi-scenario-loader">
        <!-- JS renders scenario toggle buttons here -->
      </div>
      <div class="field">
        <label class="field-label">Remaining Balance</label>
        <div class="input-prefix-wrap">
          <span class="input-prefix">$</span>
          <input type="text" id="refi-current-balance" inputmode="numeric" placeholder="0"
                 class="input-field" autocomplete="off" aria-label="Remaining loan balance">
        </div>
      </div>
      <div class="field">
        <label class="field-label">Remaining Term</label>
        <div class="date-picker-row">
          <select id="refi-term-years" class="select-field" aria-label="Remaining term years">
            <!-- JS populates -->
          </select>
          <select id="refi-term-months" class="select-field" aria-label="Remaining term extra months">
            <option value="0">0 mo</option>
            <option value="1">1 mo</option>
            <option value="2">2 mo</option>
            <option value="3">3 mo</option>
            <option value="4">4 mo</option>
            <option value="5">5 mo</option>
            <option value="6">6 mo</option>
            <option value="7">7 mo</option>
            <option value="8">8 mo</option>
            <option value="9">9 mo</option>
            <option value="10">10 mo</option>
            <option value="11">11 mo</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label class="field-label">Current Interest Rate</label>
        <div class="input-suffix-wrap">
          <input type="text" id="refi-current-rate" inputmode="decimal" placeholder="6.75"
                 class="input-field" autocomplete="off" aria-label="Current interest rate">
          <span class="input-suffix">%</span>
        </div>
      </div>
    </div>

    <div class="section-header" style="margin-top:24px">
      <h2 class="section-title">New Loan</h2>
    </div>
    <div class="card">
      <div class="field">
        <label class="field-label">New Interest Rate</label>
        <div class="input-suffix-wrap">
          <input type="text" id="refi-new-rate" inputmode="decimal" placeholder="5.75"
                 class="input-field" autocomplete="off" aria-label="New interest rate">
          <span class="input-suffix">%</span>
        </div>
      </div>
      <div class="field">
        <label class="field-label">New Loan Term</label>
        <div class="toggle-group" id="refi-term-toggle" role="group" aria-label="New loan term">
          <button class="toggle-btn" data-refi-term="10" type="button">10yr</button>
          <button class="toggle-btn" data-refi-term="15" type="button">15yr</button>
          <button class="toggle-btn" data-refi-term="20" type="button">20yr</button>
          <button class="toggle-btn active" data-refi-term="30" type="button">30yr</button>
        </div>
      </div>
      <div class="field">
        <label class="field-label">Closing Costs <span class="field-optional">optional</span></label>
        <div class="input-prefix-wrap">
          <span class="input-prefix">$</span>
          <input type="text" id="refi-closing-costs" inputmode="numeric" placeholder="0"
                 class="input-field" autocomplete="off" aria-label="Closing costs">
        </div>
        <div class="field-hint">Typically 2–5% of loan amount</div>
      </div>
    </div>

    <!-- Outputs — JS renders here -->
    <div id="refi-outputs"></div>

    <!-- Cumulative savings chart -->
    <div class="card chart-card" id="refi-chart-card" hidden>
      <canvas id="refi-chart" aria-label="Chart showing cumulative savings from refinancing over time"></canvas>
    </div>

  </section>
  ```

- [ ] **Step 2: Add Refi tab button to the nav bar**

  In the `<nav class="tab-bar">`, after the Compare tab button, add:

  ```html
  <button class="tab-item" id="tab-btn-refi" data-tab="refi"
          role="tab" aria-selected="false" aria-controls="tab-refi">
    <span class="tab-icon" aria-hidden="true">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="1 4 1 10 7 10"/>
        <polyline points="23 20 23 14 17 14"/>
        <path d="M20.49 9A9 9 0 0 0 5.64 5.64L1 10M23 14l-4.64 4.36A9 9 0 0 1 3.51 15"/>
      </svg>
    </span>
    <span class="tab-label">Refi</span>
  </button>
  ```

- [ ] **Step 3: Verify HTML renders without errors**

  Open in browser. Check the tab bar — 5 tabs should appear. Click "Refi" — nothing happens yet (no JS wired), but the tab button appears. No console errors.

- [ ] **Step 4: Commit**
  ```
  git add index.html
  git commit -m "feat: add Refi tab panel and button to HTML"
  ```

---

### Task 8: Refi tab CSS — 5-tab layout and form styles

**Files:**
- Modify: `style.css`

- [ ] **Step 1: Add Refi and 5-tab styles to `style.css`**

  Append to the end of `style.css`:

  ```css
  /* ── 5-tab bar adjustment ────────────────────────────────── */
  @media (max-width: 400px) {
    .tab-label { font-size: 9px; }
    .tab-item  { padding: 10px 2px; }
  }

  /* ── Refi tab ────────────────────────────────────────────── */
  .refi-scenario-loader {
    display: flex;
    align-items: center;
    gap: 10px;
    margin-bottom: 20px;
    flex-wrap: wrap;
  }

  .refi-loader-label {
    font-size: 0.8125rem;
    font-weight: 600;
    color: #374151;
    flex-shrink: 0;
  }

  /* Break-even card */
  .refi-breakeven-card {
    background: #1B3A5C;
    color: #fff;
    border-radius: 14px;
    padding: 20px;
    margin-bottom: 16px;
    text-align: center;
  }

  .refi-breakeven-label {
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.08em;
    opacity: 0.75;
    margin-bottom: 8px;
  }

  .refi-breakeven-value {
    font-size: 1.5rem;
    font-weight: 800;
    letter-spacing: -0.02em;
    margin-bottom: 4px;
  }

  .refi-breakeven-sub {
    font-size: 0.875rem;
    opacity: 0.85;
  }

  .refi-breakeven-card.error {
    background: #FEF2F2;
    color: #991B1B;
  }

  .refi-breakeven-card.immediate {
    background: #ECFDF5;
    color: #065F46;
  }

  /* Refi comparison table */
  .refi-compare-table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.875rem;
  }

  .refi-compare-table th {
    text-align: left;
    font-size: 0.75rem;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.06em;
    color: #64748B;
    padding: 8px 0 10px;
    border-bottom: 2px solid #E2E8F0;
  }

  .refi-compare-table th:not(:first-child),
  .refi-compare-table td:not(:first-child) {
    text-align: right;
  }

  .refi-compare-table td {
    padding: 9px 0;
    color: #374151;
    border-bottom: 1px solid #F1F5F9;
  }

  .refi-compare-table tr.highlight td {
    font-weight: 700;
  }

  .refi-net-savings {
    margin-top: 14px;
    padding: 12px 14px;
    border-radius: 10px;
    font-size: 0.9rem;
    font-weight: 600;
  }

  .refi-net-savings.positive { background: rgba(5,150,105,0.08);  color: #065F46; }
  .refi-net-savings.negative { background: rgba(220,38,38,0.08);  color: #991B1B; }
  ```

- [ ] **Step 2: Verify tab bar looks correct**

  Open the app in browser at ~375px width (iPhone simulation in DevTools). The 5 tabs should all be visible. Labels may be slightly smaller on very narrow screens — that's expected and correct.

- [ ] **Step 3: Commit**
  ```
  git add style.css
  git commit -m "feat: add Refi tab CSS and 5-tab bar adjustment"
  ```

---

### Task 9: `renderRefiTab()` — scenario loader, inputs, wiring

**Files:**
- Modify: `app.js`

- [ ] **Step 1: Add `renderRefiTab` after `renderComparePrepayment` in `app.js`**

  ```js
  // ─── Refi tab ─────────────────────────────────────────────
  function renderRefiTab() {
    renderRefiScenarioLoader();
    setRefiInputsFromState();
    renderRefiOutputs();
  }

  function renderRefiScenarioLoader() {
    const loader = qs('#refi-scenario-loader');
    if (!loader) return;
    loader.innerHTML = '<span class="refi-loader-label">Load from:</span>';
    const grp = document.createElement('div');
    grp.className = 'toggle-group';
    // "Manual" option
    const manualBtn = document.createElement('button');
    manualBtn.className = 'toggle-btn' + (state.refi.sourceScenario === null ? ' active' : '');
    manualBtn.type = 'button';
    manualBtn.textContent = 'Manual';
    manualBtn.addEventListener('click', () => {
      state.refi.sourceScenario = null;
      qsa('button', grp).forEach((b, bi) => b.classList.toggle('active', bi === 0));
      saveState();
    });
    grp.appendChild(manualBtn);
    // One button per active scenario
    for (let i = 0; i < state.scenarioCount; i++) {
      const btn = document.createElement('button');
      btn.className = 'toggle-btn' + (state.refi.sourceScenario === i ? ' active' : '');
      btn.type = 'button';
      btn.textContent = 'Scenario ' + CONFIG.scenarioLabels[i];
      btn.addEventListener('click', () => {
        state.refi.sourceScenario = i;
        qsa('button', grp).forEach((b, bi) => b.classList.toggle('active', bi === i + 1));
        // Auto-fill from scenario
        const sc = state.scenarios[i];
        const { balance, remainingMonths } = calcRemainingBalanceAtToday(sc);
        state.refi.currentBalance    = balance;
        state.refi.currentRate       = sc.interestRate;
        state.refi.currentTermMonths = remainingMonths;
        setRefiInputsFromState();
        renderRefiOutputs();
        saveState();
      });
      grp.appendChild(btn);
    }
    loader.appendChild(grp);
  }

  function setRefiInputsFromState() {
    const refi = state.refi;

    // Remaining balance
    const balEl = qs('#refi-current-balance');
    if (balEl) balEl.value = refi.currentBalance > 0 ? Math.round(refi.currentBalance).toLocaleString('en-US') : '';

    // Remaining term selects
    const termYearsSel = qs('#refi-term-years');
    const termMoSel    = qs('#refi-term-months');
    if (termYearsSel && !termYearsSel.options.length) {
      for (let y = 0; y <= 30; y++) {
        const o = document.createElement('option');
        o.value = y; o.textContent = y + ' yr' + (y !== 1 ? 's' : '');
        termYearsSel.appendChild(o);
      }
    }
    if (termYearsSel) {
      const yrs = Math.floor(refi.currentTermMonths / 12);
      const mos = refi.currentTermMonths % 12;
      termYearsSel.value = yrs;
      if (termMoSel) termMoSel.value = mos;
    }

    // Current rate
    const curRateEl = qs('#refi-current-rate');
    if (curRateEl) curRateEl.value = refi.currentRate > 0 ? refi.currentRate : '';

    // New rate
    const newRateEl = qs('#refi-new-rate');
    if (newRateEl) newRateEl.value = refi.newRate > 0 ? refi.newRate : '';

    // New term toggle
    qsa('[data-refi-term]').forEach(btn => {
      btn.classList.toggle('active', parseInt(btn.dataset.refiTerm) === refi.newTermYears);
    });

    // Closing costs
    const ccEl = qs('#refi-closing-costs');
    if (ccEl) ccEl.value = refi.closingCosts > 0 ? Math.round(refi.closingCosts).toLocaleString('en-US') : '';
  }

  function wireRefiEvents() {
    const onChange = () => { renderRefiOutputs(); saveState(); };

    const balEl = qs('#refi-current-balance');
    if (balEl) balEl.addEventListener('input', () => {
      autoFormatDollar(balEl);
      state.refi.currentBalance = parse$(balEl.value);
      onChange();
    });

    const termYearsSel = qs('#refi-term-years');
    const termMoSel    = qs('#refi-term-months');
    if (termYearsSel) termYearsSel.addEventListener('change', () => {
      const mos = termMoSel ? parseInt(termMoSel.value) : 0;
      state.refi.currentTermMonths = parseInt(termYearsSel.value) * 12 + mos;
      onChange();
    });
    if (termMoSel) termMoSel.addEventListener('change', () => {
      const yrs = termYearsSel ? parseInt(termYearsSel.value) : 0;
      state.refi.currentTermMonths = yrs * 12 + parseInt(termMoSel.value);
      onChange();
    });

    const curRateEl = qs('#refi-current-rate');
    if (curRateEl) curRateEl.addEventListener('input', () => {
      state.refi.currentRate = parseFloat(curRateEl.value) || 0;
      onChange();
    });

    const newRateEl = qs('#refi-new-rate');
    if (newRateEl) newRateEl.addEventListener('input', () => {
      state.refi.newRate = parseFloat(newRateEl.value) || 0;
      onChange();
    });

    qsa('[data-refi-term]').forEach(btn => {
      btn.addEventListener('click', () => {
        state.refi.newTermYears = parseInt(btn.dataset.refiTerm);
        qsa('[data-refi-term]').forEach(b => b.classList.toggle('active', b === btn));
        onChange();
      });
    });

    const ccEl = qs('#refi-closing-costs');
    if (ccEl) ccEl.addEventListener('input', () => {
      autoFormatDollar(ccEl);
      state.refi.closingCosts = parse$(ccEl.value);
      onChange();
    });
  }
  ```

- [ ] **Step 2: Wire `switchTab` and `updateAll` for Refi tab**

  In `switchTab()`, add after the compare branch:
  ```js
  if (name === 'refi') renderRefiTab();
  ```

  In `updateAll()`, add after the compare branch:
  ```js
  else if (state.activeTab === 'refi') renderRefiTab();
  ```

  In `init()`, after the CSV export button listener, add:
  ```js
  // Wire Refi tab events (called once, inputs persist in DOM)
  wireRefiEvents();
  ```

- [ ] **Step 3: Verify Refi tab loads and scenario loader works**

  Open the app. Fill in $500k home, 20% down, 6.75%, 30yr. Click the Refi tab. Scenario loader shows "Manual | Scenario A". Click "Scenario A" — remaining balance, term, and rate fields auto-fill. Fields are editable after auto-fill.

- [ ] **Step 4: Commit**
  ```
  git add app.js
  git commit -m "feat: add renderRefiTab, renderRefiScenarioLoader, wireRefiEvents"
  ```

---

### Task 10: `renderRefiOutputs()` and `renderRefiChart()` — outputs and chart

**Files:**
- Modify: `app.js`

- [ ] **Step 1: Add `renderRefiOutputs` and `renderRefiChart` after `wireRefiEvents` in `app.js`**

  ```js
  function renderRefiOutputs() {
    const container = qs('#refi-outputs');
    const chartCard = qs('#refi-chart-card');
    if (!container) return;

    const result = calcRefi(state.refi);

    if (!result) {
      container.innerHTML = '<div class="payoff-no-data" style="margin:24px 0">Enter current loan details and new rate above.</div>';
      if (chartCard) chartCard.hidden = true;
      if (refiChart) { refiChart.destroy(); refiChart = null; }
      return;
    }

    if (result.error) {
      const msgs = {
        rate_not_lower: 'New rate must be lower than the current rate.',
        no_savings:     'New loan does not reduce the monthly payment.',
      };
      container.innerHTML = `
        <div class="refi-breakeven-card error">
          <div class="refi-breakeven-label">Cannot Calculate</div>
          <div class="refi-breakeven-value" style="font-size:1rem">${msgs[result.error] || 'Check your inputs.'}</div>
        </div>`;
      if (chartCard) chartCard.hidden = true;
      if (refiChart) { refiChart.destroy(); refiChart = null; }
      return;
    }

    // Break-even card
    let breakevenHTML;
    if (result.breakEvenMonths === 0) {
      breakevenHTML = `
        <div class="refi-breakeven-card immediate">
          <div class="refi-breakeven-label">Break-Even</div>
          <div class="refi-breakeven-value">Immediate</div>
          <div class="refi-breakeven-sub">No closing costs — savings start right away</div>
        </div>`;
    } else {
      const beYrs = Math.floor(result.breakEvenMonths / 12);
      const beMos = result.breakEvenMonths % 12;
      const beStr = beYrs > 0
        ? `${beYrs}yr ${beMos > 0 ? beMos + 'mo' : ''}`.trim()
        : `${beMos}mo`;
      breakevenHTML = `
        <div class="refi-breakeven-card">
          <div class="refi-breakeven-label">Break-Even</div>
          <div class="refi-breakeven-value">${beStr} &mdash; ${fmtDate(result.breakEvenDate.year, result.breakEvenDate.month)}</div>
          <div class="refi-breakeven-sub">Monthly savings: ${fmt$(result.monthlySavings)}/mo</div>
        </div>`;
    }

    // Comparison table
    const rows = [
      ['Monthly P&I',    fmt$(result.currentPI),           fmt$(result.newPI)],
      ['Total Interest', fmt$(result.currentInterest),      fmt$(result.newInterest)],
      ['Payoff Date',    fmtDate(result.currentPayoffDate.year, result.currentPayoffDate.month),
                         fmtDate(result.newPayoffDate.year, result.newPayoffDate.month)],
      ['Lifetime Cost',  fmt$(result.currentLifetimeCost),  fmt$(result.newLifetimeCost), true],
    ];
    const tableRows = rows.map(([label, cur, nw, hi]) =>
      `<tr${hi ? ' class="highlight"' : ''}><td>${label}</td><td>${cur}</td><td>${nw}</td></tr>`
    ).join('');

    const netClass = result.netSavings >= 0 ? 'positive' : 'negative';
    const netLabel = result.netSavings >= 0
      ? `Refinancing saves ${fmt$(result.netSavings)} over the life of the loan (after closing costs)`
      : `Refinancing costs ${fmt$(Math.abs(result.netSavings))} more over the life of the loan`;

    container.innerHTML = `
      ${breakevenHTML}
      <div class="card" style="margin-bottom:16px">
        <table class="refi-compare-table">
          <thead><tr><th>Metric</th><th>Current Loan</th><th>New Loan</th></tr></thead>
          <tbody>${tableRows}</tbody>
        </table>
        <div class="refi-net-savings ${netClass}">${netLabel}</div>
      </div>`;

    if (chartCard) chartCard.hidden = false;
    renderRefiChart(result);
  }

  function renderRefiChart(result) {
    const canvas = qs('#refi-chart');
    if (!canvas) return;
    if (refiChart) { refiChart.destroy(); refiChart = null; }
    if (!result || result.error) return;

    const maxM  = result.chartMonths;
    const step  = Math.max(1, Math.floor(maxM / 60));
    const labels = [], savings = [];

    for (let i = 0; i < maxM; i += step) {
      const total = CURRENT_MONTH + i;
      const yr    = CURRENT_YEAR + Math.floor((total - 1) / 12);
      const mo    = ((total - 1) % 12) + 1;
      labels.push(fmtDate(yr, mo));
      savings.push(result.cumulativeSavings[i] ?? 0);
    }
    // Ensure last point
    if (savings[savings.length - 1] !== result.cumulativeSavings[maxM - 1]) {
      const total = CURRENT_MONTH + maxM - 1;
      const yr    = CURRENT_YEAR + Math.floor((total - 1) / 12);
      const mo    = ((total - 1) % 12) + 1;
      labels.push(fmtDate(yr, mo));
      savings.push(result.cumulativeSavings[maxM - 1]);
    }

    // Segment colors: red below zero, green above zero
    const pointColors = savings.map(v => v >= 0 ? '#059669' : '#DC2626');

    // Break-even plugin — vertical dashed line
    const bePlugin = {
      id: 'refiBreakEven',
      afterDraw(chart) {
        if (!result.breakEvenMonths) return;
        const idx = Math.round(result.breakEvenMonths / step);
        if (idx >= labels.length) return;
        const x = chart.scales.x.getPixelForTick(idx);
        const { top, bottom } = chart.chartArea;
        const ctx = chart.ctx;
        ctx.save();
        ctx.strokeStyle = '#94A3B8';
        ctx.lineWidth = 1.5;
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        ctx.moveTo(x, top);
        ctx.lineTo(x, bottom);
        ctx.stroke();
        // Label
        ctx.fillStyle = '#64748B';
        ctx.font = '11px -apple-system, sans-serif';
        ctx.fillText('Break-even', x + 4, top + 14);
        ctx.restore();
      },
    };

    const C = CONFIG.colors;
    refiChart = new Chart(canvas, {
      type: 'line',
      data: { labels, datasets: [{
        label: 'Cumulative Savings',
        data: savings,
        borderColor: pointColors,
        segment: { borderColor: ctx => ctx.p1.parsed.y >= 0 ? '#059669' : '#DC2626' },
        backgroundColor: 'rgba(5,150,105,0.05)',
        borderWidth: 2.5,
        pointRadius: 0,
        fill: true,
        tension: 0.3,
      }]},
      plugins: [bePlugin],
      options: {
        responsive: true, maintainAspectRatio: true,
        interaction: { mode: 'index', intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: { callbacks: { label: ctx => `Cumulative savings: ${fmt$(ctx.raw)}` } },
        },
        scales: {
          x: { ticks: { color: C.chartText, font: { size: 11 }, maxTicksLimit: 8 }, grid: { color: C.chartGrid } },
          y: { ticks: { color: C.chartText, font: { size: 11 }, callback: v => '$' + (v >= 0 ? '' : '-') + Math.abs(v/1000).toFixed(0) + 'k' }, grid: { color: C.chartGrid } },
        },
      },
    });
  }
  ```

- [ ] **Step 2: Verify Refi tab end-to-end**

  Open the app. Fill in $500k, 20% down, 6.75%, 30yr start May 2026. Click Refi tab. Load Scenario A. Enter new rate 5.75%, closing costs $8,000. Verify:
  - Break-even card shows ~34 months and the correct calendar date
  - Comparison table shows monthly savings, total interest, payoff date, lifetime cost
  - Net savings line shows positive amount
  - Chart renders with line starting below zero (negative = closing costs not yet recovered) then crossing zero at break-even

- [ ] **Step 3: Commit**
  ```
  git add app.js
  git commit -m "feat: add renderRefiOutputs and renderRefiChart"
  ```

---

### Task 11: Refi state in `saveState` / `loadState`

**Files:**
- Modify: `app.js`

- [ ] **Step 1: Add `refi` to `saveState()` in `app.js`**

  Find `saveState()`. The `localStorage.setItem` call serializes an object. Add `refi: state.refi` to it:

  ```js
  localStorage.setItem(CONFIG.storageKey, JSON.stringify({
    scenarioCount: state.scenarioCount,
    scenarios:     state.scenarios,
    payoff:        state.payoff,
    compare:       state.compare,
    activeTab:     state.activeTab,
    csvScenario:   state.csvScenario,
    refi:          state.refi,
  }));
  ```

- [ ] **Step 2: Add `refi` to `loadState()` in `app.js`**

  Find `loadState()`. After the `if (s.csvScenario != null)` line, add:
  ```js
  if (s.refi) Object.assign(state.refi, s.refi);
  ```

- [ ] **Step 3: Verify persistence**

  Open the app, go to Refi tab, enter some values (balance, rates). Reload the page. Navigate to Refi tab — values should be restored.

- [ ] **Step 4: Commit**
  ```
  git add app.js
  git commit -m "feat: persist refi state in localStorage"
  ```

---

## FEATURE 3 — URL State Sharing

---

### Task 12: Share button HTML and CSS

**Files:**
- Modify: `index.html`
- Modify: `style.css`

- [ ] **Step 1: Add share button and toast to `index.html`**

  Find the `.app-header`. Currently it contains only the `<h1 class="app-title">`. Change it to:

  ```html
  <header class="app-header">
    <h1 class="app-title">Home Payoff Planner</h1>
    <button id="share-btn" class="btn-share" type="button" aria-label="Copy shareable link">
      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"
           stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="18" cy="5" r="3"/>
        <circle cx="6" cy="12" r="3"/>
        <circle cx="18" cy="19" r="3"/>
        <line x1="8.59" y1="13.51" x2="15.42" y2="17.49"/>
        <line x1="15.41" y1="6.51" x2="8.59" y2="10.49"/>
      </svg>
    </button>
  </header>
  ```

  Then, immediately after the `</header>` tag, add the toast:
  ```html
  <div id="share-toast" class="share-toast" hidden role="status" aria-live="polite">Link copied!</div>
  ```

- [ ] **Step 2: Add share button and toast CSS to `style.css`**

  Append to `style.css`:

  ```css
  /* ── Share button ────────────────────────────────────────── */
  .app-header {
    justify-content: space-between;
  }

  .btn-share {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 38px;
    height: 38px;
    border-radius: 10px;
    color: rgba(255,255,255,0.8);
    background: rgba(255,255,255,0.1);
    transition: background 0.15s, color 0.15s;
    flex-shrink: 0;
    -webkit-tap-highlight-color: transparent;
  }

  .btn-share:hover  { background: rgba(255,255,255,0.2); color: #fff; }
  .btn-share:active { opacity: 0.7; }

  /* ── Share toast ─────────────────────────────────────────── */
  .share-toast {
    position: fixed;
    top: 64px;
    left: 50%;
    transform: translateX(-50%);
    background: #1E293B;
    color: #fff;
    font-size: 0.875rem;
    font-weight: 600;
    padding: 10px 20px;
    border-radius: 100px;
    z-index: 300;
    pointer-events: none;
    box-shadow: 0 4px 16px rgba(0,0,0,0.2);
    animation: toastIn 0.2s ease both;
  }

  @keyframes toastIn {
    from { opacity: 0; transform: translateX(-50%) translateY(-8px); }
    to   { opacity: 1; transform: translateX(-50%) translateY(0); }
  }
  ```

- [ ] **Step 3: Verify visual**

  Open the app. A share icon (network/share icon with three circles and two lines) should appear in the top-right of the header. Clicking it does nothing yet — that's expected.

- [ ] **Step 4: Commit**
  ```
  git add index.html style.css
  git commit -m "feat: add share button and toast HTML + CSS"
  ```

---

### Task 13: `encodeStateToURL()`, `decodeStateFromURL()`, `showShareToast()` — URL sharing logic

**Files:**
- Modify: `app.js`

- [ ] **Step 1: Add `showShareToast`, `encodeStateToURL`, `decodeStateFromURL` after `exportCSV` in `app.js`**

  ```js
  // ─── URL state sharing ────────────────────────────────────
  function showShareToast() {
    const toast = qs('#share-toast');
    if (!toast) return;
    clearTimeout(showShareToast._t);
    toast.hidden = false;
    showShareToast._t = setTimeout(() => { toast.hidden = true; }, 2500);
  }

  function encodeStateToURL() {
    try {
      const snapshot = {
        scenarioCount: state.scenarioCount,
        scenarios:     state.scenarios,
        payoff:        state.payoff,
        compare:       state.compare,
        activeTab:     state.activeTab,
        refi:          state.refi,
      };
      const encoded = btoa(encodeURIComponent(JSON.stringify(snapshot)));
      const hash    = '#s=' + encoded;
      const url     = location.origin + location.pathname + hash;
      history.replaceState(null, '', hash);

      // Copy to clipboard — with textarea fallback for older mobile browsers
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).catch(() => fallbackCopy(url));
      } else {
        fallbackCopy(url);
      }
      showShareToast();
    } catch (_) {}
  }

  function fallbackCopy(text) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    try { document.execCommand('copy'); } catch (_) {}
    document.body.removeChild(ta);
  }

  function decodeStateFromURL() {
    const hash = window.location.hash;
    if (!hash.startsWith('#s=')) return false;
    try {
      const encoded = hash.slice(3);
      const s = JSON.parse(decodeURIComponent(atob(encoded)));
      // Validate required top-level keys before applying
      if (!s.scenarioCount || !Array.isArray(s.scenarios) || !s.payoff) return false;
      state.scenarioCount = s.scenarioCount;
      s.scenarios.forEach((sc, i) => { if (state.scenarios[i]) Object.assign(state.scenarios[i], sc); });
      Object.assign(state.payoff, s.payoff);
      if (s.compare) Object.assign(state.compare, s.compare);
      if (s.activeTab) state.activeTab = s.activeTab;
      if (s.refi && state.refi) Object.assign(state.refi, s.refi);
      // Clean the URL — remove the hash so it doesn't clutter the bar
      history.replaceState(null, '', location.pathname);
      return true;
    } catch (_) {
      return false;
    }
  }
  ```

- [ ] **Step 2: Wire share button and decode in `init()` in `app.js`**

  Find `init()`. The first line is `loadState();`. Change the top of `init()` to:

  ```js
  function init() {
    loadState();
    decodeStateFromURL(); // Override with URL state if present (does not touch localStorage)
  ```

  Then, before `renderScenarios();` at the bottom of `init()`, add:
  ```js
  qs('#share-btn').addEventListener('click', encodeStateToURL);
  ```

- [ ] **Step 3: Verify share round-trip in browser**

  1. Open the app. Fill in $600k home, 15% down, 7.0%, 30yr.
  2. Enable biweekly payments in the Payoff tab.
  3. Click the share button in the header. Toast "Link copied!" appears for 2.5s.
  4. The URL bar now shows a `#s=...` hash.
  5. Open a new browser tab, paste the URL, press Enter.
  6. The app loads with the exact same values: $600k, 15% down, 7.0%, Payoff tab active (or whatever tab was active), biweekly enabled.
  7. Reload the second tab — values are still from the URL (not localStorage from the first tab).
  8. Verify the new tab's URL is clean (no hash after load).

- [ ] **Step 4: Commit**
  ```
  git add app.js
  git commit -m "feat: add URL state sharing — encode, decode, share button wiring"
  ```

---

### Task 14: Final verification and push

- [ ] **Step 1: Full manual smoke test**

  Run through all three features together:

  **Invest vs. Pay Down:**
  - Fill in $500k, 20% down, 6.75%, 30yr
  - Payoff tab → enable $500/mo extra principal
  - Invest section renders with two stat groups and verdict
  - Change return rate to 10% — stats update
  - Toggle biweekly on + off — section re-renders correctly
  - Disable all prepayment — empty state message appears

  **Refi tab:**
  - Enter Refi tab → shows input form
  - Load Scenario A — fields auto-fill
  - Enter new rate 5.75%, closing costs $8,000
  - Break-even card appears with month count and calendar date
  - Comparison table and chart render
  - Enter a new rate higher than current — error state shows
  - Clear inputs — "Enter details" placeholder shows

  **URL Sharing:**
  - Set up a multi-scenario comparison (2 scenarios, different rates)
  - Enable lump sum payment in Payoff tab
  - Click share — toast appears, URL hash set
  - Open a new tab with the URL — exact state restored
  - Verify Refi state is also preserved (enter some refi values, share, reload)

- [ ] **Step 2: Push to GitHub**
  ```
  git push origin main
  ```

  GitHub Pages will rebuild automatically. Verify the live site at `https://jordanrodz.github.io/home-payoff-planner/` within ~2 minutes.

- [ ] **Step 3: Test on mobile (optional but recommended)**

  Open the live URL on a phone. Verify:
  - 5 tabs all visible and tappable in the bottom nav
  - Refi tab inputs are usable with the mobile keyboard
  - Share button tappable and toast visible
  - Invest section chart renders at mobile width

---

## Self-Review Notes

**Spec coverage check:**
- Invest: rate input ✓, whole-number rounding ✓, empty state ✓, chart with two lines ✓, break-even dashed line ✓, three stat rows ✓, verdict ✓
- Refi: scenario picker with manual override ✓, remaining balance auto-calc ✓, break-even card ✓, comparison table ✓, savings chart with color segments ✓, error states (rate not lower, no savings) ✓
- URL: header button ✓, full state encoded ✓, auto-load on open ✓, localStorage untouched ✓, hash cleaned from URL ✓, toast ✓, clipboard fallback ✓

**No placeholders:** All code blocks are complete and runnable.

**Type consistency:** `calcMonthlyPI` used identically throughout. `fmt$` / `fmtDate` / `parse$` / `qs` / `qsa` used consistently with existing codebase. `state.refi` field names match across `calcRefi`, `setRefiInputsFromState`, `wireRefiEvents`, `saveState`, `loadState`, and `decodeStateFromURL`.
