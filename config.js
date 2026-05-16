// Home Payoff Planner — App Configuration
// Edit this file to change default values and reference links.

const CONFIG = {

  // ─── Default Input Values ────────────────────────────────────────────────

  defaults: {
    homePrice:          0,        // dollars — intentionally blank on first load
    downPaymentPct:     20,       // percent of home price
    loanTermYears:      30,       // 30 or 15
    interestRate:       6.75,     // annual percent
    propertyTaxRate:    1.1,      // annual percent of home value
    hoaMonthly:         0,        // dollars per month
    homeInsurancePct:   0.5,      // annual percent of home value
    pmiRate:            0.85,     // annual percent of loan amount (auto-applied when LTV > 80%)
    pmiRemovalLTV:      80,       // percent — PMI removed when equity reaches this level
    householdIncome:    120000,   // annual dollars
    currentAge:         22,       // years
    investReturnRate:   7,        // percent — default assumed annual investment return
  },

  // ─── DTI Thresholds ──────────────────────────────────────────────────────

  dti: {
    green:  28,   // below this % = within standard guidelines
    amber:  36,   // between green and this % = approaching limit; above = exceeds guidelines
  },

  // ─── Scenario Labels ─────────────────────────────────────────────────────

  scenarioLabels: ['A', 'B', 'C'],

  // ─── Loan Term Options ───────────────────────────────────────────────────

  loanTerms: [30, 15],

  // ─── Rate Sensitivity Steps (percentage points from current rate) ────────

  rateSensitivityOffsets: [-1, -0.5, 0, 0.5, 1],

  // ─── Equity Milestones ───────────────────────────────────────────────────

  equityMilestones: [20, 50, 100],   // percent equity thresholds to report

  // ─── Reference Links ─────────────────────────────────────────────────────

  links: {
    freddieMacPMMS: {
      url:   'https://www.freddiemac.com/pmms',
      label: 'Check current rates — Freddie Mac PMMS',
    },
    cfpbRates: {
      url:   'https://www.consumerfinance.gov/owning-a-home/explore-rates/',
      label: 'Personalized rate estimate — CFPB',
    },
    smartAssetTax: {
      url:   'https://smartasset.com/taxes/property-taxes',
      label: 'Look up your county rate — SmartAsset',
    },
  },

  // ─── localStorage Key ────────────────────────────────────────────────────

  storageKey: 'homePayoffPlanner_v1',

  // ─── Chart Colors ────────────────────────────────────────────────────────

  colors: {
    navy:          '#1B3A5C',
    navyLight:     '#2A5285',
    amber:         '#D97706',
    green:         '#059669',
    red:           '#DC2626',
    principalLine: '#1B3A5C',
    interestLine:  '#D97706',
    balanceLine:   '#64748B',
    standardLine:  '#64748B',
    accelLine:     '#059669',
    chartGrid:     '#E2E8F0',
    chartText:     '#475569',
  },

};
