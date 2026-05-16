'use strict';

// ─── Chart instances ─────────────────────────────────────────
let amortChart  = null;
let payoffChart = null;
let investChart = null;
let refiChart   = null;
let saveTimer   = null;

const NOW           = new Date();
const CURRENT_MONTH = NOW.getMonth() + 1;
const CURRENT_YEAR  = NOW.getFullYear();

// ─── State ───────────────────────────────────────────────────
function defaultScenario() {
  return {
    homePrice:         CONFIG.defaults.homePrice,
    downPaymentPct:    CONFIG.defaults.downPaymentPct,
    downPaymentDollar: 0,
    dpMode:            'pct',
    loanTerm:          CONFIG.defaults.loanTermYears,
    interestRate:      CONFIG.defaults.interestRate,
    startMonth:        CURRENT_MONTH,
    startYear:         CURRENT_YEAR,
    propertyTaxRate:   CONFIG.defaults.propertyTaxRate,
    hoaMonthly:        CONFIG.defaults.hoaMonthly,
    homeInsurancePct:  CONFIG.defaults.homeInsurancePct,
    householdIncome:   CONFIG.defaults.householdIncome,
    currentAge:        CONFIG.defaults.currentAge,
  };
}

const state = {
  scenarioCount: 1,
  scenarios:     [defaultScenario(), defaultScenario(), defaultScenario()],
  payoff: {
    activeScenario:   0,
    biweekly:         false,
    extraPrincipal:   0,
    lumpSums:         [],
    lumpSumCounter:   0,
    investReturnRate: CONFIG.defaults.investReturnRate,
  },
  compare: {
    option:           'all',
    selectedScenario: 0,
  },
  activeTab:    'calculator',
  csvScenario:  0,
  refi: {
    sourceScenario:    null,
    currentBalance:    0,
    currentTermMonths: 360,
    currentRate:       0,
    newRate:           0,
    newTermYears:      30,
    closingCosts:      0,
  },
};

// ─── Formatting helpers ──────────────────────────────────────
function fmt$(n) {
  if (!isFinite(n) || n == null) return '—';
  return '$' + Math.round(n).toLocaleString('en-US');
}

function fmtPct(n) {
  if (!isFinite(n) || n == null) return '—';
  return n.toFixed(2) + '%';
}

function fmtDate(year, month) {
  const m = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
  return m[month - 1] + ' ' + year;
}

function parse$(s) {
  return parseFloat(String(s).replace(/[$,\s]/g, '')) || 0;
}

function autoFormatDollar(input) {
  const raw = input.value.replace(/[$,]/g, '');
  if (raw === '' || raw === '-') return;
  const n = parseFloat(raw);
  if (!isNaN(n)) input.value = Math.round(n).toLocaleString('en-US');
}

// ─── Core calculations ───────────────────────────────────────
function calcDownPct(sc) {
  if (sc.dpMode === 'dollar') {
    return sc.homePrice > 0 ? (sc.downPaymentDollar / sc.homePrice) * 100 : 0;
  }
  return sc.downPaymentPct;
}

function calcDownDollar(sc) {
  if (sc.dpMode === 'pct') {
    return sc.homePrice * (sc.downPaymentPct / 100);
  }
  return sc.downPaymentDollar;
}

function calcLoanAmount(sc) {
  const hp = sc.homePrice || 0;
  if (!hp) return 0;
  return Math.max(0, hp - calcDownDollar(sc));
}

function calcMonthlyPI(loan, annualRate, termYears) {
  if (!loan || !annualRate || !termYears) return 0;
  const r = annualRate / 100 / 12;
  const n = termYears * 12;
  if (r === 0) return loan / n;
  return loan * (r * Math.pow(1 + r, n)) / (Math.pow(1 + r, n) - 1);
}

function calcMonthlyTax(sc) {
  return ((sc.homePrice || 0) * (sc.propertyTaxRate || 0) / 100) / 12;
}

function calcMonthlyInsurance(sc) {
  return ((sc.homePrice || 0) * (sc.homeInsurancePct || 0) / 100) / 12;
}

function hasPMI(sc) {
  return calcDownPct(sc) < (100 - CONFIG.defaults.pmiRemovalLTV);
}

function calcMonthlyPMI(sc) {
  return (calcLoanAmount(sc) * CONFIG.defaults.pmiRate / 100) / 12;
}

function calcTotalMonthly(sc) {
  const loan = calcLoanAmount(sc);
  const pi   = calcMonthlyPI(loan, sc.interestRate, sc.loanTerm);
  const tax  = calcMonthlyTax(sc);
  const ins  = calcMonthlyInsurance(sc);
  const hoa  = sc.hoaMonthly || 0;
  const pmi  = hasPMI(sc) ? calcMonthlyPMI(sc) : 0;
  return { pi, tax, ins, hoa, pmi, total: pi + tax + ins + hoa + pmi };
}

function calcDTI(sc) {
  const { total } = calcTotalMonthly(sc);
  const monthly   = (sc.householdIncome || 0) / 12;
  return monthly > 0 ? (total / monthly) * 100 : null;
}

function calcAmortization(sc) {
  const loan      = calcLoanAmount(sc);
  const pi        = calcMonthlyPI(loan, sc.interestRate, sc.loanTerm);
  const r         = (sc.interestRate || 0) / 100 / 12;
  const n         = (sc.loanTerm || 30) * 12;
  const pmiAmt    = hasPMI(sc) ? calcMonthlyPMI(sc) : 0;
  const pmiLimit  = (sc.homePrice || 0) * (CONFIG.defaults.pmiRemovalLTV / 100);

  let balance      = loan;
  let cumPrincipal = 0;
  let cumInterest  = 0;
  let pmiRemovalIdx = null;
  let month = sc.startMonth;
  let year  = sc.startYear;
  const schedule = [];

  for (let i = 0; i < n && balance > 0.005; i++) {
    const interest  = balance * r;
    const principal = Math.min(pi - interest, balance);
    balance         = Math.max(balance - principal, 0);
    cumPrincipal   += principal;
    cumInterest    += interest;

    const showPMI = pmiAmt > 0 && balance > pmiLimit;
    if (pmiAmt > 0 && !showPMI && pmiRemovalIdx === null) pmiRemovalIdx = i;

    schedule.push({ i, year, month, pi, principal, interest,
                    pmi: showPMI ? pmiAmt : 0,
                    balance, cumPrincipal, cumInterest });

    month++;
    if (month > 12) { month = 1; year++; }
  }

  return { schedule, pmiRemovalIdx };
}

function calcAcceleratedAmortization(sc, payoff) {
  const loan     = calcLoanAmount(sc);
  const pi       = calcMonthlyPI(loan, sc.interestRate, sc.loanTerm);
  const r        = (sc.interestRate || 0) / 100 / 12;
  const maxN     = (sc.loanTerm || 30) * 12;
  const pmiAmt   = hasPMI(sc) ? calcMonthlyPMI(sc) : 0;
  const pmiLimit = (sc.homePrice || 0) * (CONFIG.defaults.pmiRemovalLTV / 100);

  const biweeklyExtra = payoff.biweekly ? pi / 12 : 0;
  const extraMonthly  = (payoff.extraPrincipal || 0) + biweeklyExtra;

  const lumps = [...(payoff.lumpSums || [])]
    .filter(l => l.amount > 0)
    .sort((a, b) => (a.year * 12 + a.month) - (b.year * 12 + b.month));

  let balance      = loan;
  let cumPrincipal = 0;
  let cumInterest  = 0;
  let month = sc.startMonth;
  let year  = sc.startYear;
  const schedule = [];

  for (let i = 0; i < maxN && balance > 0.005; i++) {
    // Apply lump sums due this month
    lumps.forEach(l => {
      if (l.year === year && l.month === month) {
        balance = Math.max(0, balance - l.amount);
      }
    });
    if (balance <= 0.005) break;

    const interest   = balance * r;
    const stdPrin    = Math.max(0, pi - interest);
    const extra      = Math.min(extraMonthly, Math.max(0, balance - stdPrin));
    const principal  = Math.min(stdPrin + extra, balance);
    balance          = Math.max(balance - principal, 0);
    cumPrincipal    += principal;
    cumInterest     += interest;

    const showPMI = pmiAmt > 0 && balance > pmiLimit;
    schedule.push({ i, year, month, pi: pi + extra, principal, interest,
                    pmi: showPMI ? pmiAmt : 0,
                    balance, cumPrincipal, cumInterest });

    if (balance <= 0.005) break;
    month++;
    if (month > 12) { month = 1; year++; }
  }

  return schedule;
}

function calcEquityMilestones(schedule, homePrice) {
  const result = {};
  CONFIG.equityMilestones.forEach(pct => {
    const threshold = homePrice * (pct / 100);
    const hit = schedule.find(e => (homePrice - e.balance) >= threshold);
    result[pct] = hit ? { year: hit.year, month: hit.month, idx: hit.i } : null;
  });
  return result;
}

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

    const lk = year + '-' + month;
    if (lumpLookup[lk]) portfolio += lumpLookup[lk];

    portfolio = portfolio * (1 + r) + monthlyExtra;

    const accelInterest = i < accelSched.length
      ? accelSched[i].cumInterest
      : accelSched[accelSched.length - 1].cumInterest;
    const intSaved = stdSched[i].cumInterest - accelInterest;

    investData.push(Math.round(portfolio));
    paydownData.push(Math.round(intSaved));
  }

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

function calcRateSensitivity(sc) {
  const loan = calcLoanAmount(sc);
  return CONFIG.rateSensitivityOffsets.map(offset => ({
    offset,
    rate: Math.max(0.01, sc.interestRate + offset),
    pi:   calcMonthlyPI(loan, Math.max(0.01, sc.interestRate + offset), sc.loanTerm),
  }));
}

// ─── localStorage ────────────────────────────────────────────
function saveState() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    try {
      localStorage.setItem(CONFIG.storageKey, JSON.stringify({
        scenarioCount: state.scenarioCount,
        scenarios:     state.scenarios,
        payoff:        state.payoff,
        compare:       state.compare,
        activeTab:     state.activeTab,
        csvScenario:   state.csvScenario,
        refi:          state.refi,
      }));
    } catch (_) {}
  }, 300);
}

function loadState() {
  try {
    const raw = localStorage.getItem(CONFIG.storageKey);
    if (!raw) return;
    const s = JSON.parse(raw);
    if (s.scenarioCount) state.scenarioCount = s.scenarioCount;
    if (s.scenarios)     s.scenarios.forEach((sc, i) => { if (state.scenarios[i]) Object.assign(state.scenarios[i], sc); });
    if (s.payoff)        Object.assign(state.payoff, s.payoff);
    if (s.compare)       Object.assign(state.compare, s.compare);
    if (s.activeTab)     state.activeTab    = s.activeTab;
    if (s.csvScenario != null) state.csvScenario = s.csvScenario;
    if (s.refi) Object.assign(state.refi, s.refi);
  } catch (_) {}
}

// ─── DOM helpers ─────────────────────────────────────────────
const qs  = (sel, ctx) => (ctx || document).querySelector(sel);
const qsa = (sel, ctx) => [...(ctx || document).querySelectorAll(sel)];

function populateYearSelect(sel, from, to) {
  sel.innerHTML = '';
  for (let y = from; y <= to; y++) {
    const o = document.createElement('option');
    o.value = y; o.textContent = y;
    sel.appendChild(o);
  }
}

function dtiClass(dti) {
  if (dti == null) return '';
  if (dti >= CONFIG.dti.amber)  return 'red';
  if (dti >= CONFIG.dti.green)  return 'amber';
  return 'green';
}

function dtiLabel(dti) {
  if (dti == null) return '';
  if (dti >= CONFIG.dti.amber)  return 'Exceeds guidelines';
  if (dti >= CONFIG.dti.green)  return 'Approaching limit';
  return 'Within guidelines';
}

// ─── Scenario rendering ──────────────────────────────────────
function renderScenarios() {
  const container = qs('#scenarios-container');
  container.innerHTML = '';
  const tpl = document.getElementById('scenario-card-template');

  for (let i = 0; i < state.scenarioCount; i++) {
    const sc    = state.scenarios[i];
    const clone = tpl.content.cloneNode(true);
    const card  = clone.querySelector('.scenario-card');
    card.dataset.scenarioIndex = i;
    card.querySelector('.scenario-letter').textContent = CONFIG.scenarioLabels[i];

    populateYearSelect(card.querySelector('[data-field="startYear"]'), CURRENT_YEAR, CURRENT_YEAR + 50);
    setCardValues(card, sc);
    wireCardEvents(card, i);
    container.appendChild(clone);
  }

  for (let i = 0; i < state.scenarioCount; i++) updateCardOutputs(i);
}

function setCardValues(card, sc) {
  const dollarFields = { homePrice: sc.homePrice, downPaymentDollar: sc.downPaymentDollar, hoaMonthly: sc.hoaMonthly, householdIncome: sc.householdIncome };
  Object.entries(dollarFields).forEach(([f, v]) => {
    const el = card.querySelector(`[data-field="${f}"]`);
    if (el) el.value = v > 0 ? Math.round(v).toLocaleString('en-US') : '';
  });

  const numFields = { downPaymentPct: sc.downPaymentPct, interestRate: sc.interestRate, propertyTaxRate: sc.propertyTaxRate, homeInsurancePct: sc.homeInsurancePct, currentAge: sc.currentAge };
  Object.entries(numFields).forEach(([f, v]) => {
    const el = card.querySelector(`[data-field="${f}"]`);
    if (el) el.value = v;
  });

  const monthSel = card.querySelector('[data-field="startMonth"]');
  if (monthSel) monthSel.value = sc.startMonth;
  const yearSel = card.querySelector('[data-field="startYear"]');
  if (yearSel) yearSel.value = sc.startYear;

  qsa('[data-field="loanTerm"]', card).forEach(b => b.classList.toggle('active', parseInt(b.dataset.value) === sc.loanTerm));
  applyDPMode(card, sc.dpMode);
}

function applyDPMode(card, mode) {
  const pctWrap = card.querySelector('.dp-pct-wrap');
  const dolWrap = card.querySelector('.dp-dollar-wrap');
  if (!pctWrap) return;
  pctWrap.hidden = mode !== 'pct';
  dolWrap.hidden = mode !== 'dollar';
  card.querySelector('[data-dp-type="pct"]').classList.toggle('active', mode === 'pct');
  card.querySelector('[data-dp-type="dollar"]').classList.toggle('active', mode === 'dollar');
}

function readCardValues(card, idx) {
  const sc = state.scenarios[idx];
  sc.homePrice         = parse$(card.querySelector('[data-field="homePrice"]')?.value);
  sc.downPaymentPct    = parseFloat(card.querySelector('[data-field="downPaymentPct"]')?.value) || 0;
  sc.downPaymentDollar = parse$(card.querySelector('[data-field="downPaymentDollar"]')?.value);
  sc.interestRate      = parseFloat(card.querySelector('[data-field="interestRate"]')?.value) || 0;
  sc.startMonth        = parseInt(card.querySelector('[data-field="startMonth"]')?.value) || CURRENT_MONTH;
  sc.startYear         = parseInt(card.querySelector('[data-field="startYear"]')?.value) || CURRENT_YEAR;
  sc.propertyTaxRate   = parseFloat(card.querySelector('[data-field="propertyTaxRate"]')?.value) || 0;
  sc.hoaMonthly        = parse$(card.querySelector('[data-field="hoaMonthly"]')?.value);
  sc.homeInsurancePct  = parseFloat(card.querySelector('[data-field="homeInsurancePct"]')?.value) || 0;
  sc.householdIncome   = parse$(card.querySelector('[data-field="householdIncome"]')?.value);
  sc.currentAge        = parseInt(card.querySelector('[data-field="currentAge"]')?.value) || 0;
}

function updateCardOutputs(idx) {
  const card = qs(`[data-scenario-index="${idx}"]`);
  if (!card) return;
  const sc = state.scenarios[idx];

  // Insurance monthly equiv
  const insEl = card.querySelector('.insurance-monthly-equiv');
  if (insEl) insEl.textContent = fmt$(calcMonthlyInsurance(sc));

  // PMI row
  const pmiRow = card.querySelector('[data-pmi-row]');
  if (pmiRow) {
    const show = hasPMI(sc) && sc.homePrice > 0 && sc.interestRate > 0;
    pmiRow.hidden = !show;
    if (show) {
      const { schedule, pmiRemovalIdx } = calcAmortization(sc);
      card.querySelector('.pmi-monthly').textContent = fmt$(calcMonthlyPMI(sc)) + '/mo';
      if (pmiRemovalIdx !== null && schedule[pmiRemovalIdx]) {
        const e = schedule[pmiRemovalIdx];
        card.querySelector('.pmi-removal').textContent = '· removes ' + fmtDate(e.year, e.month);
      } else {
        card.querySelector('.pmi-removal').textContent = '';
      }
    }
  }

  // DTI
  const dtiEl = card.querySelector('[data-dti-display]');
  if (dtiEl) {
    const dti = calcDTI(sc);
    dtiEl.querySelector('.dti-value').textContent  = dti != null ? dti.toFixed(1) + '%' : '—';
    const badge = dtiEl.querySelector('.dti-badge');
    badge.className   = 'dti-badge' + (dti != null ? ' ' + dtiClass(dti) : '');
    badge.textContent = dtiLabel(dti);
  }

  // DP equiv
  const dpEl = card.querySelector('.dp-equiv');
  if (dpEl && sc.homePrice > 0) {
    dpEl.textContent = sc.dpMode === 'pct'
      ? '= ' + fmt$(calcDownDollar(sc))
      : '= ' + calcDownPct(sc).toFixed(1) + '%';
  } else if (dpEl) {
    dpEl.textContent = '';
  }
}

function wireCardEvents(card, idx) {
  const onDollarInput = field => {
    const el = card.querySelector(`[data-field="${field}"]`);
    if (!el) return;
    el.addEventListener('input', () => { autoFormatDollar(el); readCardValues(card, idx); updateAll(); });
  };
  ['homePrice','downPaymentDollar','hoaMonthly','householdIncome'].forEach(onDollarInput);

  ['downPaymentPct','interestRate','propertyTaxRate','homeInsurancePct','currentAge'].forEach(field => {
    const el = card.querySelector(`[data-field="${field}"]`);
    if (!el) return;
    el.addEventListener('input', () => { readCardValues(card, idx); updateAll(); });
  });

  ['startMonth','startYear'].forEach(field => {
    const el = card.querySelector(`[data-field="${field}"]`);
    if (!el) return;
    el.addEventListener('change', () => { readCardValues(card, idx); updateAll(); });
  });

  qsa('[data-field="loanTerm"]', card).forEach(btn => {
    btn.addEventListener('click', () => {
      state.scenarios[idx].loanTerm = parseInt(btn.dataset.value);
      qsa('[data-field="loanTerm"]', card).forEach(b => b.classList.toggle('active', b === btn));
      updateAll();
    });
  });

  qsa('[data-dp-type]', card).forEach(btn => {
    btn.addEventListener('click', () => {
      state.scenarios[idx].dpMode = btn.dataset.dpType;
      applyDPMode(card, btn.dataset.dpType);
      readCardValues(card, idx);
      updateAll();
    });
  });

  qsa('.tooltip-trigger', card).forEach(btn => btn.addEventListener('click', e => showTooltip(btn)));
}

// ─── Summary tab ─────────────────────────────────────────────
function renderSummaryTab() {
  renderBreakdownCards();
  renderOverviewCards();
  renderRateSensitivity();
  renderAmortizationChart();
  renderCSVPicker();
}

function renderBreakdownCards() {
  const container = qs('#summary-breakdown-container');
  container.innerHTML = '';
  for (let i = 0; i < state.scenarioCount; i++) {
    const sc  = state.scenarios[i];
    const { pi, tax, ins, hoa, pmi, total } = calcTotalMonthly(sc);
    const dti = calcDTI(sc);
    let pmiLabel = 'PMI';
    if (pmi > 0) {
      const { schedule, pmiRemovalIdx } = calcAmortization(sc);
      if (pmiRemovalIdx !== null && schedule[pmiRemovalIdx]) {
        const e = schedule[pmiRemovalIdx];
        pmiLabel = `PMI · removes ${fmtDate(e.year, e.month)}`;
      }
    }
    const el = document.createElement('div');
    el.className = 'summary-card';
    el.innerHTML = `
      <div class="summary-card-header">
        <div class="summary-card-scenario">Scenario ${CONFIG.scenarioLabels[i]}</div>
        <div class="summary-card-total">${fmt$(total)}</div>
        <div class="summary-card-sub">${sc.loanTerm}-yr fixed · ${sc.interestRate}% · ${fmt$(calcLoanAmount(sc))} loan</div>
      </div>
      <div class="summary-breakdown">
        <div class="breakdown-row"><span>Principal &amp; Interest</span><span class="breakdown-value">${fmt$(pi)}</span></div>
        <div class="breakdown-row"><span>Property Tax</span><span class="breakdown-value">${fmt$(tax)}</span></div>
        <div class="breakdown-row"><span>Home Insurance</span><span class="breakdown-value">${fmt$(ins)}</span></div>
        ${hoa > 0 ? `<div class="breakdown-row"><span>HOA</span><span class="breakdown-value">${fmt$(hoa)}</span></div>` : ''}
        ${pmi > 0 ? `<div class="breakdown-row"><span>${pmiLabel}</span><span class="breakdown-value">${fmt$(pmi)}</span></div>` : ''}
        <div class="breakdown-row total"><span>Total</span><span class="breakdown-value">${fmt$(total)}</span></div>
      </div>
      <div class="summary-dti-bar">
        <span class="summary-dti-label">Front-end DTI</span>
        <span style="font-weight:700">${dti != null ? dti.toFixed(1) + '%' : '—'}</span>
        ${dti != null ? `<span class="dti-badge ${dtiClass(dti)}">${dtiLabel(dti)}</span>` : ''}
      </div>`;
    container.appendChild(el);
  }
}

function renderOverviewCards() {
  const container = qs('#summary-overview-container');
  container.innerHTML = '';
  for (let i = 0; i < state.scenarioCount; i++) {
    const sc   = state.scenarios[i];
    const loan = calcLoanAmount(sc);
    const el   = document.createElement('div');
    el.className = 'overview-card';
    if (!loan || !sc.interestRate) {
      el.innerHTML = `<div class="overview-card-header">Scenario ${CONFIG.scenarioLabels[i]}</div>
        <div class="overview-stats"><div class="payoff-no-data">Enter home price &amp; rate to see overview</div></div>`;
      container.appendChild(el); continue;
    }
    const { schedule } = calcAmortization(sc);
    const last = schedule[schedule.length - 1];
    const totalInterest = last.cumInterest;
    const payoffAge     = (sc.currentAge || 0) + Math.round(schedule.length / 12);
    const milestones    = calcEquityMilestones(schedule, sc.homePrice);

    let msHTML = '';
    CONFIG.equityMilestones.forEach(pct => {
      const m = milestones[pct];
      const mAge = m ? (sc.currentAge || 0) + Math.round((m.idx + 1) / 12) : null;
      msHTML += `<div class="milestone-row">
        <span class="milestone-label">${pct}% equity</span>
        <span class="milestone-value">${m ? fmtDate(m.year, m.month) + ' · Age ' + mAge : '—'}</span>
      </div>`;
    });

    el.innerHTML = `
      <div class="overview-card-header">Scenario ${CONFIG.scenarioLabels[i]}</div>
      <div class="overview-stats">
        <div class="overview-stat"><span class="overview-stat-label">Loan Amount</span><span class="overview-stat-value">${fmt$(loan)}</span></div>
        <div class="overview-stat"><span class="overview-stat-label">Total Interest Paid</span><span class="overview-stat-value">${fmt$(totalInterest)}</span></div>
        <div class="overview-stat"><span class="overview-stat-label">Total Cost of Home</span><span class="overview-stat-value">${fmt$(sc.homePrice + totalInterest)}</span></div>
        <div class="overview-stat"><span class="overview-stat-label">Payoff Date</span><span class="overview-stat-value">${fmtDate(last.year, last.month)}</span></div>
        <div class="overview-stat"><span class="overview-stat-label">Your Age at Payoff</span><span class="overview-stat-value">${payoffAge}</span></div>
      </div>
      <div class="overview-milestones">
        <div class="milestone-title">Equity Milestones</div>${msHTML}
      </div>`;
    container.appendChild(el);
  }
}

function renderRateSensitivity() {
  const c = qs('#rate-sensitivity-container');
  c.innerHTML = '';
  const active = [];
  for (let i = 0; i < state.scenarioCount; i++) {
    if (state.scenarios[i].homePrice && state.scenarios[i].interestRate) active.push(i);
  }
  if (!active.length) { c.innerHTML = '<div class="payoff-no-data">Enter home price &amp; rate to see rate sensitivity</div>'; return; }

  const headers = active.map(i => `<th>Scenario ${CONFIG.scenarioLabels[i]}</th>`).join('');
  let rows = '';
  CONFIG.rateSensitivityOffsets.forEach(offset => {
    const isBase = offset === 0;
    const cells  = active.map(i => {
      const sc   = state.scenarios[i];
      const rate = Math.max(0.01, sc.interestRate + offset);
      return `<td>${fmt$(calcMonthlyPI(calcLoanAmount(sc), rate, sc.loanTerm))}</td>`;
    }).join('');
    const sign  = offset > 0 ? '+' : '';
    const label = isBase ? 'Current rate' : `${sign}${offset}%`;
    rows += `<tr class="${isBase ? 'baseline' : ''}"><td>${label}</td>${cells}</tr>`;
  });
  c.innerHTML = `<table class="rate-table"><thead><tr><th>Rate Offset</th>${headers}</tr></thead><tbody>${rows}</tbody></table>`;
}

function renderCSVPicker() {
  const picker = qs('#csv-scenario-picker');
  picker.innerHTML = '';
  if (state.scenarioCount <= 1) return;
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:10px';
  wrap.innerHTML = '<span style="font-size:0.8125rem;font-weight:600;color:#374151">Export scenario:</span>';
  const grp = document.createElement('div');
  grp.className = 'toggle-group';
  for (let i = 0; i < state.scenarioCount; i++) {
    const btn = document.createElement('button');
    btn.className = 'toggle-btn' + (i === state.csvScenario ? ' active' : '');
    btn.textContent = CONFIG.scenarioLabels[i];
    btn.addEventListener('click', () => {
      state.csvScenario = i;
      qsa('button', grp).forEach((b, bi) => b.classList.toggle('active', bi === i));
    });
    grp.appendChild(btn);
  }
  wrap.appendChild(grp);
  picker.appendChild(wrap);
}

// ─── Amortization chart ───────────────────────────────────────
function renderAmortizationChart() {
  const canvas = qs('#amortization-chart');
  if (!canvas) return;
  if (amortChart) { amortChart.destroy(); amortChart = null; }

  const sc   = state.scenarios[0];
  const loan = calcLoanAmount(sc);
  if (!loan || !sc.interestRate) return;

  const { schedule } = calcAmortization(sc);
  const step  = Math.max(1, Math.floor(schedule.length / 60));
  const labels = [], balData = [], cumPData = [], cumIData = [];

  schedule.forEach((e, i) => {
    if (i % step !== 0 && i !== schedule.length - 1) return;
    labels.push(fmtDate(e.year, e.month));
    balData.push(Math.round(e.balance));
    cumPData.push(Math.round(e.cumPrincipal));
    cumIData.push(Math.round(e.cumInterest));
  });

  const C = CONFIG.colors;
  amortChart = new Chart(canvas, {
    type: 'line',
    data: { labels, datasets: [
      { label: 'Remaining Balance',      data: balData,  borderColor: C.balanceLine,   backgroundColor: 'rgba(100,116,139,0.06)', borderWidth: 2, pointRadius: 0, fill: true, tension: 0.3 },
      { label: 'Cumulative Principal',   data: cumPData, borderColor: C.principalLine, backgroundColor: 'transparent',            borderWidth: 2, pointRadius: 0, fill: false, tension: 0.3 },
      { label: 'Cumulative Interest',    data: cumIData, borderColor: C.interestLine,  backgroundColor: 'transparent',            borderWidth: 2, pointRadius: 0, fill: false, tension: 0.3 },
    ]},
    options: {
      responsive: true, maintainAspectRatio: true,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { position: 'bottom', labels: { boxWidth: 12, font: { size: 12 }, color: C.chartText } },
        tooltip: { callbacks: { label: ctx => `${ctx.dataset.label}: ${fmt$(ctx.raw)}` } },
      },
      scales: {
        x: { ticks: { color: C.chartText, font: { size: 11 }, maxTicksLimit: 8 }, grid: { color: C.chartGrid } },
        y: { ticks: { color: C.chartText, font: { size: 11 }, callback: v => '$' + (v/1000).toFixed(0) + 'k' }, grid: { color: C.chartGrid } },
      },
    },
  });
}

// ─── Payoff tab ───────────────────────────────────────────────
function renderPayoffTab() {
  const picker = qs('#payoff-scenario-picker');
  const toggle = qs('#payoff-scenario-toggle');

  if (state.scenarioCount > 1) {
    picker.hidden = false;
    toggle.innerHTML = '';
    for (let i = 0; i < state.scenarioCount; i++) {
      const btn = document.createElement('button');
      btn.className = 'toggle-btn' + (i === state.payoff.activeScenario ? ' active' : '');
      btn.textContent = 'Scenario ' + CONFIG.scenarioLabels[i];
      btn.addEventListener('click', () => {
        state.payoff.activeScenario = i;
        qsa('button', toggle).forEach((b, bi) => b.classList.toggle('active', bi === i));
        renderPayoffOutputs(); renderPayoffChart(); saveState();
      });
      toggle.appendChild(btn);
    }
  } else {
    picker.hidden = true;
  }

  updateBiweeklyExtra();
  renderPayoffOutputs();
  renderPayoffChart();
  renderInvestSection();
}

function updateBiweeklyExtra() {
  const sc = state.scenarios[state.payoff.activeScenario];
  const pi = calcMonthlyPI(calcLoanAmount(sc), sc.interestRate, sc.loanTerm);
  const el = qs('#biweekly-extra-amount');
  if (el) el.textContent = fmt$(pi) + '/yr extra';
}

function anyPrepaymentActive() {
  return state.payoff.biweekly
      || state.payoff.extraPrincipal > 0
      || (state.payoff.lumpSums || []).some(l => l.amount > 0);
}

function renderPayoffOutputs() {
  const container = qs('#payoff-outputs');
  const sc        = state.scenarios[state.payoff.activeScenario];
  const loan      = calcLoanAmount(sc);

  if (!loan || !sc.interestRate) {
    container.innerHTML = '<div class="payoff-no-data">Enter home price &amp; rate in the Calculator tab first</div>';
    return;
  }

  const { schedule: stdSched } = calcAmortization(sc);
  const accelSched = calcAcceleratedAmortization(sc, state.payoff);
  const hasAccel   = anyPrepaymentActive();

  const stdLast   = stdSched[stdSched.length - 1];
  const accelLast = accelSched[accelSched.length - 1];
  const stdAge    = (sc.currentAge || 0) + Math.round(stdSched.length / 12);
  const accelAge  = (sc.currentAge || 0) + Math.round(accelSched.length / 12);
  const savedMos  = stdSched.length - accelSched.length;
  const savedYrs  = Math.floor(Math.abs(savedMos) / 12);
  const savedMo   = Math.abs(savedMos) % 12;
  const intSaved  = stdLast.cumInterest - accelLast.cumInterest;

  const accelDate = fmtDate(accelLast.year, accelLast.month);
  const stdDate   = fmtDate(stdLast.year, stdLast.month);

  container.innerHTML = `
    <div class="payoff-output-grid">
      <div class="payoff-stat-card">
        <div class="payoff-stat-label">Standard Payoff</div>
        <div class="payoff-stat-value">${stdDate}</div>
        <div class="payoff-stat-sub">Age ${stdAge}</div>
      </div>
      <div class="payoff-stat-card">
        <div class="payoff-stat-label">Standard Interest</div>
        <div class="payoff-stat-value">${fmt$(stdLast.cumInterest)}</div>
        <div class="payoff-stat-sub">Total paid to lender</div>
      </div>
      <div class="payoff-stat-card accent">
        <div class="payoff-stat-label">Accelerated Payoff</div>
        <div class="payoff-stat-value">${hasAccel ? accelDate : stdDate}</div>
        <div class="payoff-stat-sub">Age ${hasAccel ? accelAge : stdAge}</div>
      </div>
      <div class="payoff-stat-card accent">
        <div class="payoff-stat-label">Accelerated Interest</div>
        <div class="payoff-stat-value">${fmt$(hasAccel ? accelLast.cumInterest : stdLast.cumInterest)}</div>
        <div class="payoff-stat-sub">Total paid to lender</div>
      </div>
    </div>
    ${hasAccel ? `
    <div class="payoff-savings-card">
      <div class="payoff-savings-row"><span class="payoff-savings-label">Time saved</span><span class="payoff-savings-value">${savedYrs}y ${savedMo}m</span></div>
      <div class="payoff-savings-row"><span class="payoff-savings-label">Interest saved</span><span class="payoff-savings-value">${fmt$(intSaved)}</span></div>
    </div>` : ''}
    <div class="payoff-age-banner">
      <div class="payoff-age-context">Standard payoff</div>
      <div class="payoff-age-headline">You will be <strong>${stdAge} years old</strong> when you pay off this home</div>
      ${hasAccel ? `<div class="payoff-age-sub">With prepayments: age ${accelAge} · ${accelDate}</div>` : ''}
    </div>`;
}

function renderPayoffChart() {
  const canvas = qs('#payoff-chart');
  if (!canvas) return;
  if (payoffChart) { payoffChart.destroy(); payoffChart = null; }

  const sc   = state.scenarios[state.payoff.activeScenario];
  const loan = calcLoanAmount(sc);
  if (!loan || !sc.interestRate) return;

  const { schedule: stdSched } = calcAmortization(sc);
  const accelSched = calcAcceleratedAmortization(sc, state.payoff);
  const maxLen = stdSched.length;
  const step   = Math.max(1, Math.floor(maxLen / 60));
  const labels = [], stdBal = [], acBal = [];

  for (let i = 0; i < maxLen; i += step) {
    const e = stdSched[i];
    labels.push(fmtDate(e.year, e.month));
    stdBal.push(Math.round(e.balance));
    acBal.push(i < accelSched.length ? Math.round(accelSched[i].balance) : 0);
  }
  if (!labels.includes(fmtDate(stdSched[maxLen-1].year, stdSched[maxLen-1].month))) {
    const last = stdSched[maxLen-1];
    labels.push(fmtDate(last.year, last.month));
    stdBal.push(0);
    acBal.push(0);
  }

  const C = CONFIG.colors;
  payoffChart = new Chart(canvas, {
    type: 'line',
    data: { labels, datasets: [
      { label: 'Standard',    data: stdBal, borderColor: C.standardLine, backgroundColor: 'rgba(100,116,139,0.06)', borderWidth: 2,   pointRadius: 0, fill: true,  tension: 0.3 },
      { label: 'Accelerated', data: acBal,  borderColor: C.accelLine,    backgroundColor: 'rgba(5,150,105,0.06)',   borderWidth: 2.5, pointRadius: 0, fill: true,  tension: 0.3 },
    ]},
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

// ─── Refi calculations ───────────────────────────────────────
function calcRemainingBalanceAtToday(sc) {
  const loan = calcLoanAmount(sc);
  if (!loan || !sc.interestRate) return { balance: 0, remainingMonths: sc.loanTerm * 12 };

  if (sc.startYear > CURRENT_YEAR || (sc.startYear === CURRENT_YEAR && sc.startMonth > CURRENT_MONTH)) {
    return { balance: loan, remainingMonths: sc.loanTerm * 12 };
  }

  const { schedule } = calcAmortization(sc);
  const entry = schedule.find(e => e.year === CURRENT_YEAR && e.month === CURRENT_MONTH);
  if (!entry) return { balance: 0, remainingMonths: 0 };
  const remainingMonths = schedule.length - entry.i;
  return { balance: Math.round(entry.balance), remainingMonths };
}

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

  let beMonth = CURRENT_MONTH + breakEvenMonths;
  let beYear  = CURRENT_YEAR + Math.floor((beMonth - 1) / 12);
  beMonth     = ((beMonth - 1) % 12) + 1;

  let curInterest = 0, bal1 = currentBalance, r1 = currentRate / 100 / 12;
  for (let i = 0; i < currentTermMonths && bal1 > 0.005; i++) {
    const int = bal1 * r1;
    bal1 = Math.max(bal1 - (currentPI - int), 0);
    curInterest += int;
  }

  const n2 = newTermYears * 12;
  let newInterest = 0, bal2 = currentBalance, r2 = newRate / 100 / 12;
  for (let i = 0; i < n2 && bal2 > 0.005; i++) {
    const int = bal2 * r2;
    bal2 = Math.max(bal2 - (newPI - int), 0);
    newInterest += int;
  }

  const addMonths = m => {
    const total = CURRENT_MONTH + m - 1;
    return { year: CURRENT_YEAR + Math.floor(total / 12), month: total % 12 + 1 };
  };

  const netSavings  = Math.round((curInterest - newInterest) - costs);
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
    currentInterest:     Math.round(curInterest),
    newInterest:         Math.round(newInterest),
    currentPayoffDate:   addMonths(currentTermMonths),
    newPayoffDate:       addMonths(n2),
    netSavings,
    cumulativeSavings,
    currentLifetimeCost: Math.round(currentBalance + curInterest),
    newLifetimeCost:     Math.round(currentBalance + newInterest + costs),
    chartMonths,
  };
}

// ─── Invest vs. Pay Down ─────────────────────────────────────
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
      { label: 'Portfolio (invest)',        data: iData, borderColor: C.accelLine,    backgroundColor: 'rgba(5,150,105,0.06)',  borderWidth: 2.5, pointRadius: 0, fill: true, tension: 0.3 },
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

// ─── Compare tab ─────────────────────────────────────────────
function renderCompareTab() {
  const empty   = qs('#compare-empty-state');
  const content = qs('#compare-content');
  if (state.scenarioCount < 2) { empty.hidden = false; content.hidden = true; return; }
  empty.hidden = true; content.hidden = false;

  renderCompareTable();
  renderCompareLoadToggle();

  qs('#compare-opt-all').classList.toggle('active', state.compare.option === 'all');
  qs('#compare-opt-single').classList.toggle('active', state.compare.option === 'single');
  qs('#compare-prepayment-results').hidden = state.compare.option !== 'all';
  qs('#compare-single-picker').hidden      = state.compare.option !== 'single';

  if (state.compare.option === 'all') renderComparePrepayment();
}

function renderCompareTable() {
  const container = qs('#compare-table-container');
  const hdrs = Array.from({length: state.scenarioCount}, (_, i) => `<th>Scenario ${CONFIG.scenarioLabels[i]}</th>`).join('');

  const schedules = Array.from({length: state.scenarioCount}, (_, i) => {
    const sc = state.scenarios[i];
    return calcLoanAmount(sc) && sc.interestRate ? calcAmortization(sc).schedule : null;
  });

  const rowDefs = [
    ['Home Price',         (sc)       => fmt$(sc.homePrice)],
    ['Down Payment',       (sc)       => `${fmt$(calcDownDollar(sc))} (${calcDownPct(sc).toFixed(1)}%)`],
    ['Loan Amount',        (sc)       => fmt$(calcLoanAmount(sc))],
    ['Interest Rate',      (sc)       => sc.interestRate + '%'],
    ['Loan Term',          (sc)       => sc.loanTerm + ' years'],
    ['Monthly P&I',        (sc)       => fmt$(calcMonthlyPI(calcLoanAmount(sc), sc.interestRate, sc.loanTerm))],
    ['Total Monthly',      (sc)       => fmt$(calcTotalMonthly(sc).total), true],
    ['Total Interest',     (sc, sch)  => sch ? fmt$(sch[sch.length-1].cumInterest) : '—'],
    ['Total Cost of Home', (sc, sch)  => sch ? fmt$(sc.homePrice + sch[sch.length-1].cumInterest) : '—', true],
    ['Payoff Date',        (sc, sch)  => sch ? fmtDate(sch[sch.length-1].year, sch[sch.length-1].month) : '—'],
    ['Age at Payoff',      (sc, sch)  => sch ? String((sc.currentAge||0) + Math.round(sch.length/12)) : '—'],
  ];

  const rows = rowDefs.map(([label, fn, hi]) => {
    const cells = Array.from({length: state.scenarioCount}, (_, i) =>
      `<td${hi ? ' class="highlight"' : ''}>${fn(state.scenarios[i], schedules[i])}</td>`
    ).join('');
    return `<tr><td>${label}</td>${cells}</tr>`;
  }).join('');

  container.innerHTML = `<table class="compare-table">
    <thead><tr><th>Metric</th>${hdrs}</tr></thead>
    <tbody>${rows}</tbody>
  </table>`;
}

function renderCompareLoadToggle() {
  const toggle = qs('#compare-load-toggle');
  toggle.innerHTML = '';
  for (let i = 0; i < state.scenarioCount; i++) {
    const btn = document.createElement('button');
    btn.className = 'toggle-btn' + (i === state.compare.selectedScenario ? ' active' : '');
    btn.textContent = 'Scenario ' + CONFIG.scenarioLabels[i];
    btn.addEventListener('click', () => {
      state.compare.selectedScenario = i;
      state.payoff.activeScenario    = i;
      qsa('button', toggle).forEach((b, bi) => b.classList.toggle('active', bi === i));
      const msg = qs('#compare-load-confirm');
      msg.hidden = false;
      msg.textContent = `Scenario ${CONFIG.scenarioLabels[i]} is now active in the Payoff tab.`;
      saveState();
    });
    toggle.appendChild(btn);
  }
}

function renderComparePrepayment() {
  const results = qs('#compare-prepayment-results');
  results.innerHTML = '';
  if (!anyPrepaymentActive()) {
    results.innerHTML = '<div class="card"><div class="payoff-no-data">Enable prepayment options in the Payoff tab to compare across scenarios</div></div>';
    return;
  }
  for (let i = 0; i < state.scenarioCount; i++) {
    const sc   = state.scenarios[i];
    const loan = calcLoanAmount(sc);
    if (!loan || !sc.interestRate) continue;
    const { schedule: std } = calcAmortization(sc);
    const accel  = calcAcceleratedAmortization(sc, state.payoff);
    const stdL   = std[std.length-1];
    const accelL = accel[accel.length-1];
    const savedM = std.length - accel.length;
    const savedY = Math.floor(Math.abs(savedM)/12);
    const savedMo = Math.abs(savedM)%12;
    const stdAge  = (sc.currentAge||0) + Math.round(std.length/12);
    const accelAge= (sc.currentAge||0) + Math.round(accel.length/12);
    const intSaved= stdL.cumInterest - accelL.cumInterest;

    const card = document.createElement('div');
    card.className = 'card';
    card.innerHTML = `
      <div style="font-size:.75rem;font-weight:700;text-transform:uppercase;letter-spacing:.07em;color:#64748B;margin-bottom:12px">Scenario ${CONFIG.scenarioLabels[i]}</div>
      <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #F1F5F9;font-size:.9rem"><span style="color:#475569">Standard</span><span style="font-weight:600">${fmtDate(stdL.year,stdL.month)} · Age ${stdAge}</span></div>
      <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #F1F5F9;font-size:.9rem"><span style="color:#475569">Accelerated</span><span style="font-weight:600;color:#059669">${fmtDate(accelL.year,accelL.month)} · Age ${accelAge}</span></div>
      <div style="display:flex;justify-content:space-between;padding:7px 0;border-bottom:1px solid #F1F5F9;font-size:.9rem"><span style="color:#475569">Time saved</span><span style="font-weight:700;color:#059669">${savedY}y ${savedMo}m</span></div>
      <div style="display:flex;justify-content:space-between;padding:7px 0;font-size:.9rem"><span style="color:#475569">Interest saved</span><span style="font-weight:700;color:#059669">${fmt$(intSaved)}</span></div>`;
    results.appendChild(card);
  }
}

// ─── Refi tab ─────────────────────────────────────────────────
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

  for (let i = 0; i < state.scenarioCount; i++) {
    const btn = document.createElement('button');
    btn.className = 'toggle-btn' + (state.refi.sourceScenario === i ? ' active' : '');
    btn.type = 'button';
    btn.textContent = 'Scenario ' + CONFIG.scenarioLabels[i];
    btn.addEventListener('click', () => {
      state.refi.sourceScenario = i;
      qsa('button', grp).forEach((b, bi) => b.classList.toggle('active', bi === i + 1));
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

  const balEl = qs('#refi-current-balance');
  if (balEl) balEl.value = refi.currentBalance > 0 ? Math.round(refi.currentBalance).toLocaleString('en-US') : '';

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
    termYearsSel.value = Math.floor(refi.currentTermMonths / 12);
    if (termMoSel) termMoSel.value = refi.currentTermMonths % 12;
  }

  const curRateEl = qs('#refi-current-rate');
  if (curRateEl) curRateEl.value = refi.currentRate > 0 ? refi.currentRate : '';

  const newRateEl = qs('#refi-new-rate');
  if (newRateEl) newRateEl.value = refi.newRate > 0 ? refi.newRate : '';

  qsa('[data-refi-term]').forEach(btn => {
    btn.classList.toggle('active', parseInt(btn.dataset.refiTerm) === refi.newTermYears);
  });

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

  const rows = [
    ['Monthly P&amp;I',    fmt$(result.currentPI),           fmt$(result.newPI)],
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
  if (savings[savings.length - 1] !== result.cumulativeSavings[maxM - 1]) {
    const total = CURRENT_MONTH + maxM - 1;
    const yr    = CURRENT_YEAR + Math.floor((total - 1) / 12);
    const mo    = ((total - 1) % 12) + 1;
    labels.push(fmtDate(yr, mo));
    savings.push(result.cumulativeSavings[maxM - 1]);
  }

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

// ─── CSV export ───────────────────────────────────────────────
function exportCSV() {
  const idx  = state.scenarioCount === 1 ? 0 : state.csvScenario;
  const sc   = state.scenarios[idx];
  const loan = calcLoanAmount(sc);
  if (!loan || !sc.interestRate) return;

  const { schedule } = calcAmortization(sc);
  const header = 'Payment #,Date,Payment Amount,Principal,Interest,PMI,Remaining Balance';
  const rows   = schedule.map(e =>
    [e.i+1, fmtDate(e.year,e.month), e.pi.toFixed(2), e.principal.toFixed(2),
     e.interest.toFixed(2), e.pmi.toFixed(2), e.balance.toFixed(2)].join(',')
  );
  const csv  = [header, ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv' });
  const url  = URL.createObjectURL(blob);
  const a    = Object.assign(document.createElement('a'), { href: url, download: `amortization-scenario-${CONFIG.scenarioLabels[idx]}.csv` });
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

// ─── URL state sharing ────────────────────────────────────────
function showShareToast() {
  const toast = qs('#share-toast');
  if (!toast) return;
  clearTimeout(showShareToast._t);
  toast.hidden = false;
  showShareToast._t = setTimeout(() => { toast.hidden = true; }, 2500);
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
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(url).catch(() => fallbackCopy(url));
    } else {
      fallbackCopy(url);
    }
    showShareToast();
  } catch (_) {}
}

function decodeStateFromURL() {
  const hash = window.location.hash;
  if (!hash.startsWith('#s=')) return false;
  try {
    const encoded = hash.slice(3);
    const s = JSON.parse(decodeURIComponent(atob(encoded)));
    if (!s.scenarioCount || !Array.isArray(s.scenarios) || !s.payoff) return false;
    state.scenarioCount = s.scenarioCount;
    s.scenarios.forEach((sc, i) => { if (state.scenarios[i]) Object.assign(state.scenarios[i], sc); });
    Object.assign(state.payoff, s.payoff);
    if (s.compare) Object.assign(state.compare, s.compare);
    if (s.activeTab) state.activeTab = s.activeTab;
    if (s.refi && state.refi) Object.assign(state.refi, s.refi);
    history.replaceState(null, '', location.pathname);
    return true;
  } catch (_) {
    return false;
  }
}

// ─── Tooltip ─────────────────────────────────────────────────
function showTooltip(trigger) {
  const tip  = qs('#tooltip');
  const text = trigger.dataset.tooltip;
  if (!tip || !text) return;
  tip.textContent = text;
  tip.classList.add('visible');
  const rect = trigger.getBoundingClientRect();
  const tw   = Math.min(320, window.innerWidth - 32);
  let left   = Math.max(16, Math.min(rect.left, window.innerWidth - tw - 16));
  let top    = rect.top - 100;
  if (top < 8) top = rect.bottom + 8;
  tip.style.cssText = `left:${left}px;top:${top}px;max-width:${tw}px`;
}

function hideTooltip() { qs('#tooltip')?.classList.remove('visible'); }

// ─── Lump sums ────────────────────────────────────────────────
function renderLumpSumList() {
  const list = qs('#lump-sum-list');
  list.innerHTML = '';
  const tpl = document.getElementById('lump-sum-template');
  state.payoff.lumpSums.forEach(lump => {
    const clone = tpl.content.cloneNode(true);
    const row   = clone.querySelector('.lump-sum-row');
    row.dataset.lumpId = lump.id;
    const amtEl = row.querySelector('.lump-amount');
    amtEl.value = lump.amount > 0 ? Math.round(lump.amount).toLocaleString('en-US') : '';
    amtEl.addEventListener('input', () => { autoFormatDollar(amtEl); lump.amount = parse$(amtEl.value); renderPayoffOutputs(); renderPayoffChart(); renderInvestSection(); saveState(); });
    const monthEl = row.querySelector('.lump-month');
    monthEl.value = lump.month;
    monthEl.addEventListener('change', () => { lump.month = parseInt(monthEl.value); renderPayoffOutputs(); renderPayoffChart(); renderInvestSection(); saveState(); });
    const yearEl = row.querySelector('.lump-year');
    populateYearSelect(yearEl, CURRENT_YEAR, CURRENT_YEAR + 50);
    yearEl.value = lump.year;
    yearEl.addEventListener('change', () => { lump.year = parseInt(yearEl.value); renderPayoffOutputs(); renderPayoffChart(); renderInvestSection(); saveState(); });
    row.querySelector('.remove-lump').addEventListener('click', () => {
      state.payoff.lumpSums = state.payoff.lumpSums.filter(l => l.id !== lump.id);
      renderLumpSumList(); renderPayoffOutputs(); renderPayoffChart(); renderInvestSection(); saveState();
    });
    list.appendChild(clone);
  });
}

// ─── Master update ────────────────────────────────────────────
function updateAll() {
  for (let i = 0; i < state.scenarioCount; i++) updateCardOutputs(i);
  if (state.activeTab === 'summary') renderSummaryTab();
  else if (state.activeTab === 'payoff')  renderPayoffTab();
  else if (state.activeTab === 'compare') renderCompareTab();
  else if (state.activeTab === 'refi')    renderRefiTab();
  saveState();
}

// ─── Tab navigation ───────────────────────────────────────────
function switchTab(name) {
  state.activeTab = name;
  qsa('.tab-panel').forEach(p => { p.hidden = p.id !== 'tab-' + name; });
  qsa('.tab-item').forEach(btn => {
    const on = btn.dataset.tab === name;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-selected', on);
  });
  if (name === 'summary') renderSummaryTab();
  if (name === 'payoff')  renderPayoffTab();
  if (name === 'compare') renderCompareTab();
  if (name === 'refi')    renderRefiTab();
}

// ─── Scenario count ───────────────────────────────────────────
function setScenarioCount(count) {
  if (count > state.scenarioCount) {
    for (let i = state.scenarioCount; i < count; i++) {
      Object.assign(state.scenarios[i], JSON.parse(JSON.stringify(state.scenarios[state.scenarioCount - 1])));
    }
  }
  state.scenarioCount = count;
  document.body.dataset.scenarioCount = count;
  qsa('#scenario-count-toggle .toggle-btn').forEach(btn => {
    const on = parseInt(btn.dataset.count) === count;
    btn.classList.toggle('active', on);
    btn.setAttribute('aria-pressed', on);
  });
  state.payoff.activeScenario = Math.min(state.payoff.activeScenario, count - 1);
  state.csvScenario           = Math.min(state.csvScenario, count - 1);
  renderScenarios();
  updateAll();
}

// ─── Init ─────────────────────────────────────────────────────
function init() {
  loadState();
  decodeStateFromURL();
  document.body.dataset.scenarioCount = state.scenarioCount;

  // Scenario count toggle
  qsa('#scenario-count-toggle .toggle-btn').forEach(btn => {
    const n = parseInt(btn.dataset.count);
    btn.classList.toggle('active', n === state.scenarioCount);
    btn.setAttribute('aria-pressed', n === state.scenarioCount);
    btn.addEventListener('click', () => setScenarioCount(n));
  });

  // Tab nav
  qsa('.tab-item').forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

  // Payoff option A — biweekly
  qs('#option-a-toggle').addEventListener('change', function () {
    state.payoff.biweekly  = this.checked;
    qs('#option-a-detail').hidden = !this.checked;
    updateBiweeklyExtra(); renderPayoffOutputs(); renderPayoffChart(); renderInvestSection(); saveState();
  });

  // Payoff option B — extra principal
  qs('#option-b-toggle').addEventListener('change', function () {
    qs('#option-b-detail').hidden = !this.checked;
    if (!this.checked) { state.payoff.extraPrincipal = 0; qs('#extra-principal-input').value = ''; }
    renderPayoffOutputs(); renderPayoffChart(); renderInvestSection(); saveState();
  });
  qs('#extra-principal-input').addEventListener('input', function () {
    autoFormatDollar(this); state.payoff.extraPrincipal = parse$(this.value);
    renderPayoffOutputs(); renderPayoffChart(); renderInvestSection(); saveState();
  });

  // Payoff option C — lump sums
  qs('#option-c-toggle').addEventListener('change', function () {
    qs('#option-c-detail').hidden = !this.checked;
    if (!this.checked) { state.payoff.lumpSums = []; qs('#lump-sum-list').innerHTML = ''; }
    renderPayoffOutputs(); renderPayoffChart(); renderInvestSection(); saveState();
  });
  qs('#add-lump-sum-btn').addEventListener('click', () => {
    state.payoff.lumpSumCounter++;
    state.payoff.lumpSums.push({ id: state.payoff.lumpSumCounter, amount: 0, month: CURRENT_MONTH, year: CURRENT_YEAR });
    renderLumpSumList();
  });

  // CSV export
  qs('#csv-export-btn').addEventListener('click', exportCSV);

  // Compare options
  qs('#compare-opt-all').addEventListener('click', () => {
    state.compare.option = 'all';
    qs('#compare-prepayment-results').hidden = false;
    qs('#compare-single-picker').hidden      = true;
    qs('#compare-opt-all').classList.add('active');
    qs('#compare-opt-single').classList.remove('active');
    renderComparePrepayment(); saveState();
  });
  qs('#compare-opt-single').addEventListener('click', () => {
    state.compare.option = 'single';
    qs('#compare-prepayment-results').hidden = true;
    qs('#compare-single-picker').hidden      = false;
    qs('#compare-opt-single').classList.add('active');
    qs('#compare-opt-all').classList.remove('active');
    saveState();
  });

  // Tooltip dismiss
  document.addEventListener('click', e => { if (!e.target.closest('.tooltip-trigger')) hideTooltip(); });

  // Restore payoff toggle UI from saved state
  qs('#option-a-toggle').checked = state.payoff.biweekly;
  qs('#option-a-detail').hidden  = !state.payoff.biweekly;
  if (state.payoff.extraPrincipal > 0) {
    qs('#option-b-toggle').checked = true;
    qs('#option-b-detail').hidden  = false;
    qs('#extra-principal-input').value = Math.round(state.payoff.extraPrincipal).toLocaleString('en-US');
  }
  if (state.payoff.lumpSums && state.payoff.lumpSums.length > 0) {
    qs('#option-c-toggle').checked = true;
    qs('#option-c-detail').hidden  = false;
    renderLumpSumList();
  }

  qs('#share-btn').addEventListener('click', encodeStateToURL);
  wireRefiEvents();
  renderScenarios();
  switchTab(state.activeTab || 'calculator');
}

document.addEventListener('DOMContentLoaded', init);
