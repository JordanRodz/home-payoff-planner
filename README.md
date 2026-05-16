# Home Payoff Planner

A personal mortgage calculator and early payoff simulator. Built as a static frontend app — no server required. Hosted on GitHub Pages and accessible from any browser on any device.

---

## 1. Enabling GitHub Pages

After the repository is pushed to GitHub, follow these steps to make the app live:

1. Go to your repository on GitHub: `https://github.com/JordanRodz/home-payoff-planner`
2. Click the **Settings** tab (top navigation bar of the repo)
3. In the left sidebar, click **Pages**
4. Under **Source**, select **Deploy from a branch**
5. Under **Branch**, select **main** and leave the folder set to `/ (root)`
6. Click **Save**

GitHub will take 1–3 minutes to build and deploy. Your app will be live at:

```
https://jordanrodz.github.io/home-payoff-planner/
```

You can bookmark this URL or add it to your phone's home screen (see Section 2). Your PC does not need to be on for the app to work — it is served entirely by GitHub's infrastructure.

---

## 2. Adding to Your Phone's Home Screen

Bookmarking the app to your home screen gives it a full-screen, app-like experience with no browser chrome.

### iPhone (Safari)
1. Open the app URL in **Safari** (not Chrome — only Safari supports home screen shortcuts with full-screen mode on iOS)
2. Tap the **Share** button (the box with an arrow pointing up) in the bottom toolbar
3. Scroll down and tap **Add to Home Screen**
4. Name it **Home Payoff** (or anything you prefer) and tap **Add**

The app will appear on your home screen and open full-screen, hiding the Safari browser bar.

### Android (Chrome)
1. Open the app URL in **Chrome**
2. Tap the **three-dot menu** (⋮) in the top-right corner
3. Tap **Add to Home screen**
4. Confirm the name and tap **Add**

The app will appear as an icon on your home screen and open in a dedicated window.

---

## 3. Changing Default Values in `config.js`

All default values the app uses on first load are stored in `config.js`. You can edit this file directly in the GitHub web editor or by cloning the repo locally.

### How to edit on GitHub (no coding setup required)
1. Go to your repo: `https://github.com/JordanRodz/home-payoff-planner`
2. Click on `config.js`
3. Click the **pencil icon** (Edit this file) in the top-right corner
4. Make your changes
5. Scroll down and click **Commit changes**
6. GitHub Pages will redeploy automatically within ~1 minute

### Available defaults

| Key | Default | What it controls |
|-----|---------|-----------------|
| `homePrice` | `0` | Starting home price (0 = blank on first load) |
| `downPaymentPct` | `20` | Starting down payment percentage |
| `loanTermYears` | `30` | Default loan term (30 or 15) |
| `interestRate` | `6.75` | Default interest rate |
| `propertyTaxRate` | `1.1` | Default annual property tax rate (%) |
| `hoaMonthly` | `0` | Default monthly HOA fee |
| `homeInsurancePct` | `0.5` | Default annual home insurance (% of home value) |
| `pmiRate` | `0.85` | PMI rate applied when down payment < 20% |
| `householdIncome` | `120000` | Default annual household income |
| `currentAge` | `22` | Default age (used for age-at-payoff calculations) |

**Example — changing default age to 25:**
```js
currentAge: 25,
```

**Example — changing default income to $150,000:**
```js
householdIncome: 150000,
```

> **Note:** Changing defaults only affects first-time loads. If you've already used the app, your saved values in localStorage will take precedence. Clear localStorage first (see Section 4) if you want the new defaults to appear.

---

## 4. How localStorage Works and How to Clear It

### What localStorage does
Every time you change a value in the app, it automatically saves your inputs to your browser's localStorage — a small storage area tied to your browser on your device. The next time you open the app, your last-entered values are restored exactly as you left them.

localStorage is:
- **Per browser and per device** — values saved on your phone are not synced to your laptop and vice versa
- **Persistent** — values survive closing the tab, closing the browser, and rebooting your device
- **Private** — data never leaves your device; nothing is sent to any server

### How to clear saved data

You may want to clear localStorage if:
- You changed defaults in `config.js` and want a fresh load
- The app is behaving unexpectedly after an update
- You want to start completely fresh

**Option 1 — Browser DevTools (any desktop browser)**
1. Open the app in your browser
2. Press `F12` to open DevTools
3. Go to the **Application** tab (Chrome/Edge) or **Storage** tab (Firefox)
4. In the left sidebar, click **Local Storage** → select the app URL
5. Right-click and select **Clear** or delete the `homePayoffPlanner_v1` key manually

**Option 2 — Browser Console (quickest)**
1. Open the app in your browser
2. Press `F12` → go to the **Console** tab
3. Paste and run:
```js
localStorage.removeItem('homePayoffPlanner_v1');
location.reload();
```

**Option 3 — Mobile (Safari on iPhone)**
1. Go to **Settings → Safari → Advanced → Website Data**
2. Search for `github.io`
3. Swipe left on the entry and tap **Delete**

**Option 4 — Mobile (Chrome on Android)**
1. Open Chrome → tap the three-dot menu → **Settings**
2. Tap **Privacy and security → Clear browsing data**
3. Select **Cookies and site data** (you can uncheck browsing history to preserve that)
4. Tap **Clear data**

---

## File Structure

```
home-payoff-planner/
├── index.html    — App shell, tab navigation, HTML templates
├── style.css     — Mobile-first responsive styles
├── app.js        — All calculations, charts, localStorage, UI logic
├── config.js     — Default values and reference link URLs
└── README.md     — This file
```

## Tech Stack

- Pure HTML, CSS, JavaScript — no build tools, no frameworks, no dependencies to install
- [Chart.js 4.4.1](https://www.chartjs.org/) via cdnjs.cloudflare.com — amortization and payoff charts
- GitHub Pages — free static hosting, always on
