# Design: Invest vs. Pay Down, Refinance Calculator, URL State Sharing

**Date:** 2026-05-16  
**Project:** home-payoff-planner  
**Status:** Approved

---

## Overview

Three additive features built in sequence:

1. **Invest vs. Pay Down** — Payoff tab extension comparing extra principal against investing the same amount
2. **Refinance Calculator** — New "Refi" tab for break-even analysis on refinancing
3. **URL State Sharing** — Header share button that encodes full app state into a copyable URL

Build order is intentional: features 1 and 2 add new state; feature 3 serializes it all in one pass.

---

## Feature 1: Invest vs. Pay Down

### Placement
Bottom of the existing Payoff tab, below the Payoff Simulation section. No new tab added.

### Empty State
When no prepayment option (A/B/C) is enabled, the section renders a muted placeholder:
> "Enable a prepayment option above to see this comparison."

### Input
- **Annual return rate** — numeric input, default `7`, whole numbers only. If a decimal is entered, round to nearest integer on blur. Labeled "Assumed annual return (%)".

### Math Model
Two tracks run month-by-month from loan start to the **original loan end date** (not the accelerated payoff date — this is the apples-to-apples endpoint):

**Pay Down track:**
- Run accelerated amortization (using existing payoff logic) and accumulate cumulative interest saved vs. the standard loan each month.
- After the accelerated payoff date, the freed-up full P&I amount continues to be tracked as incremental savings each month through the original term end.

**Invest track:**
- Each month, take the same extra cash that would have gone to principal (biweekly implied extra + extra monthly principal) and add it to a running portfolio balance.
- Portfolio compounds at `(annualReturnRate / 12)` per month.
- Lump sum payments: add each lump sum amount to the portfolio at the month it would have been applied.
- After the accelerated payoff date, the freed-up full P&I amount is added to the portfolio each month through the original term end.

### Chart
- **Type:** Line chart (Chart.js), matching the existing chart style
- **X-axis:** Years 0 → original loan term
- **Y-axis:** Dollars (cumulative)
- **Line 1:** "Interest Saved" — navy (`#1B3A5C`)
- **Line 2:** "Investment Portfolio" — green (`#059669`)
- **Vertical dashed line:** at the break-even year where the two lines cross (if they do)
- If lines never cross within the term, no dashed line is drawn

### Stats (below chart)
Three stat rows:
- **At early payoff (Year X):** interest saved so far | portfolio value so far
- **At original term end (Year 30/15):** total interest saved | total portfolio value
- **Verdict line:** plain-language sentence — "Investing outperforms by $X at term end" or "Paying down saves $X more at term end"

---

## Feature 2: Refinance Calculator

### Tab
- **Label:** "Refi"
- **Position:** 5th tab, after Compare
- **Icon:** SVG arrow-cycle (↻) — visually distinct from existing tabs
- Tab bar will have 5 items; labels will scale down slightly on narrow viewports (acceptable)

### Input Section 1 — Current Loan
**Scenario loader:**
- Toggle group: "Load from Scenario A / B / C" (only shows active scenarios)
- On selection: runs amortization to today's date (`CURRENT_MONTH` / `CURRENT_YEAR`) and auto-fills:
  - Remaining balance (calculated)
  - Remaining term in months (calculated)
  - Current interest rate (from scenario)
- All three fields are editable after loading (manual override)

**Fields:**
| Field | Input type | Notes |
|-------|-----------|-------|
| Remaining balance | Dollar input | Auto-filled or manual |
| Remaining term | Two selects (years + months) | Auto-filled or manual |
| Current interest rate | % input | Auto-filled or manual |

### Input Section 2 — New Loan
| Field | Input type | Notes |
|-------|-----------|-------|
| New interest rate | % input | Manual entry |
| New loan term | Toggle: 10 / 15 / 20 / 30 yr | Wider than main calculator (refi-specific terms) |
| Closing costs | Dollar input | Defaults to blank |

### Outputs

**1. Break-even card (primary, prominent)**
> "You'll break even in **X months** — **[Month YYYY]**"
- Sub-line: "Monthly savings: $X/mo"
- If closing costs = $0, break-even is immediate; card shows "No closing costs — savings start immediately"
- If new rate ≥ current rate, card shows an error state: "New rate is not lower than current rate"

**2. Loan comparison stats**
Two columns — Current Loan vs. New Loan:
- Remaining/total interest
- Monthly P&I payment
- Payoff date
- Lifetime cost (remaining principal + remaining/total interest + closing costs for new)
- Net difference line: "Refinancing saves $X over the life of the loan" (or costs $X more if negative)

**3. Cumulative savings chart**
- Single line starting at `-closingCosts` at month 0
- Increases by monthly savings each month
- Crosses zero at break-even month (highlighted with vertical dashed line + label)
- X-axis: months (or years if term is long), Y-axis: cumulative net savings in dollars
- Color: green (`#059669`) above zero, red (`#DC2626`) below zero

### Edge Cases
- If remaining balance or closing costs is blank/zero: compute and display; closing costs = 0 is valid
- If remaining term ≤ 0 or rate fields empty: outputs show "—" with no chart rendered

---

## Feature 3: URL State Sharing

### UI
- **Share button:** SVG share icon added to the right side of `.app-header`, beside the title
- Styled as a ghost icon button (no background, matches header palette)
- On click: encode state → write to URL → copy to clipboard → show toast

### Toast
- Text: "Link copied!"
- Appears below the header, centered
- Fades out after 2.5 seconds
- Reuses existing tooltip/badge styling where possible; otherwise a small fixed banner

### Encoding
```
state JSON → JSON.stringify → encodeURIComponent → btoa → URL hash
```
Format: `https://jordanrodz.github.io/home-payoff-planner/#s=<base64>`

Decoding (on load):
```
URL hash → extract after `#s=` → atob → decodeURIComponent → JSON.parse → apply to state
```

No compression needed — estimated URL length ~1,700–1,900 chars for 3 full scenarios + lump sums, well within browser limits.

### State Snapshot (what gets serialized)
```json
{
  "scenarioCount": <number>,
  "scenarios": [<scenario 0>, <scenario 1>, <scenario 2>],
  "payoff": {
    "activeScenario": <number>,
    "biweekly": <bool>,
    "extraPrincipal": <number>,
    "lumpSums": [{ "id": ..., "amount": ..., "month": ..., "year": ... }]
  },
  "compare": { "option": <string>, "selectedScenario": <number> },
  "activeTab": <string>,
  "refi": <refi state object — added when Feature 2 is built>
}
```

### On-Load Behavior
1. App initializes normally (load localStorage → apply defaults)
2. Check `window.location.hash` for `#s=`
3. If found: decode → validate (try/catch) → **override current state** with URL state
4. Remove hash from URL bar (`history.replaceState`) for a clean URL
5. If decode throws: silently ignore, keep localStorage state (no error shown to user)
6. URL load does **not** write to localStorage — recipient's saved data is untouched

### Validation
- Wrap decode in try/catch
- After parse, verify top-level keys exist (`scenarioCount`, `scenarios`, `payoff`) before applying
- If validation fails, fall back silently

---

## Build Order & Rationale

| Step | Feature | Rationale |
|------|---------|-----------|
| 1 | Invest vs. Pay Down | Contained — extends existing tab, reuses amortization math already in `app.js`, no layout or navigation changes |
| 2 | Refinance Calculator | Adds new tab (layout change), new calculation functions, new state object |
| 3 | URL State Sharing | Done last so serializer captures state from both new features in a single implementation pass |

---

## Files Affected

| File | Changes |
|------|---------|
| `index.html` | Add Invest section to Payoff tab; add Refi tab panel + tab button; add share button to header |
| `app.js` | Invest math + chart; Refi math + chart; URL encode/decode logic; share button handler |
| `style.css` | Invest section styles; Refi tab styles; share button; toast; 5-tab bar layout |
| `config.js` | Add `investReturnRate: 7` default; add refi color(s) to `colors` block |

No new files. No new dependencies.
