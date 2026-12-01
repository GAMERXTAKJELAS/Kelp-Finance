/* Shared helpers for every page: API calls, money maths, toasts, icons. */
(function () {
  "use strict";

  const MESSAGES = {
    unauthorized: "Please sign in again.",
    invalid_credentials: "Wrong email or password.",
    too_many_attempts: "Too many tries. Please wait 15 minutes and try again.",
    email_taken: "That email already has an account. Try signing in.",
    invalid_input: "Please check what you entered.",
    not_found: "That item no longer exists.",
    last_account: "You need to keep at least one account.",
    already_has_entries: "This month already has entries here.",
    no_entries: "Add some entries this month first.",
    too_soon: "Please wait a few seconds before asking again.",
    daily_limit: "You've used today's AI summaries. Try again tomorrow.",
    ai_key_invalid: "Your AI key was rejected. Check it on the Profile page.",
    ai_rate_limited: "Your AI provider says you are going too fast. Try again in a minute.",
    ai_model_invalid: "Your AI provider does not know that model name. Check it on the Profile page.",
    encryption_unavailable: "Saving your own key is not set up on this server yet.",
    ai_unavailable: "The AI coach is not set up on this server yet.",
    ai_failed: "The AI coach could not answer. Please try again.",
    database_error: "The database is unavailable right now.",
    forbidden: "Request blocked.",
  };

  function esc(value) {
    return String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  /* ---------- API ---------- */
  async function api(path, options) {
    const opts = options || {};
    const init = { method: opts.method || "GET", credentials: "same-origin" };
    if (opts.body !== undefined) {
      init.headers = { "Content-Type": "application/json" };
      init.body = JSON.stringify(opts.body);
    }
    let res;
    try {
      res = await fetch(path, init);
    } catch {
      throw new Error("No connection. Check your internet and try again.");
    }
    let data = null;
    try {
      data = await res.json();
    } catch {
      /* empty body */
    }
    if (!res.ok) {
      const code = (data && data.error) || "server_error";
      const err = new Error(MESSAGES[code] || "Something went wrong. Please try again.");
      err.code = code;
      err.status = res.status;
      throw err;
    }
    return data;
  }

  /* ---------- toasts ---------- */
  function toast(message, type) {
    let box = document.getElementById("toasts");
    if (!box) {
      box = document.createElement("div");
      box.id = "toasts";
      box.setAttribute("role", "status");
      document.body.appendChild(box);
    }
    const el = document.createElement("div");
    el.className = "toast" + (type === "error" ? " error" : "");
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  /* ---------- money + periods (same rules as the Worker) ---------- */
  const KINDS = {
    active_income: { label: "Active income", singular: "active income", hint: "Money you work for \u2014 part-time job, freelance, allowance. Repeats every month until you remove it.", tone: "active", titleHint: "e.g. Part-time barista", repeats: true },
    passive_income: { label: "Passive income", singular: "passive income", hint: "Money that comes in on its own \u2014 dividends, interest, rent. Repeats monthly as an estimate you can correct.", tone: "passive", titleHint: "e.g. ASB dividend", repeats: true },
    bill: { label: "Bills", singular: "bill", hint: "Fixed monthly costs \u2014 rent, phone, subscriptions, PTPTN. Repeats every month until you remove it.", tone: "bill", titleHint: "e.g. Phone plan", repeats: true },
    expense: { label: "Expenses", singular: "expense", hint: "Day-to-day spending \u2014 food, transport, shopping.", tone: "expense", titleHint: "e.g. Lunch at cafeteria", repeats: false },
    saving: { label: "Savings", singular: "saving", hint: "Money you set aside \u2014 emergency fund, ASB, goals.", tone: "saving", titleHint: "e.g. Emergency fund", repeats: false },
  };

  const round2 = (n) => Math.round(n * 100) / 100;

  function summarize(entries) {
    const sum = (k) => round2(entries.filter((e) => e.kind === k).reduce((a, e) => a + Number(e.amount), 0));
    const activeIncome = sum("active_income");
    const passiveIncome = sum("passive_income");
    const bills = sum("bill");
    const expenses = sum("expense");
    const savings = sum("saving");
    const totalIncome = round2(activeIncome + passiveIncome);
    const totalOut = round2(bills + expenses);
    const balance = round2(totalIncome - totalOut - savings);
    const savingsRate = totalIncome > 0 ? Math.round((savings / totalIncome) * 1000) / 10 : 0;
    return { activeIncome, passiveIncome, totalIncome, bills, expenses, savings, totalOut, balance, savingsRate };
  }

  const rm = new Intl.NumberFormat("en-MY", { style: "currency", currency: "MYR", minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const formatRM = (n) => rm.format(n).replace("MYR", "RM").replace(/\u00a0/g, " ");

  const toPeriod = (d) => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0");
  function periodRange(period) {
    const [y, m] = period.split("-").map(Number);
    const last = new Date(y, m, 0).getDate();
    const mm = String(m).padStart(2, "0");
    return { start: y + "-" + mm + "-01", end: y + "-" + mm + "-" + String(last).padStart(2, "0") };
  }
  function shiftPeriod(period, delta) {
    const [y, m] = period.split("-").map(Number);
    return toPeriod(new Date(y, m - 1 + delta, 1));
  }
  function periodLabel(period) {
    const [y, m] = period.split("-").map(Number);
    return new Date(y, m - 1, 1).toLocaleDateString("en-MY", { month: "long", year: "numeric" });
  }
  const isValidPeriod = (p) => typeof p === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);

  /* ---------- icons (Lucide-style strokes) ---------- */
  const svg = (inner, cls) =>
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"' +
    (cls ? ' class="' + cls + '"' : "") + ">" + inner + "</svg>";
  const ICONS = {
    plus: svg('<path d="M5 12h14M12 5v14"/>'),
    trash: svg('<path d="M3 6h18M8 6V4h8v2M19 6l-1 14H6L5 6M10 11v6M14 11v6"/>'),
    pencil: svg('<path d="M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z"/>'),
    more: svg('<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>'),
    copy: svg('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10"/>'),
    left: svg('<path d="m15 18-6-6 6-6"/>'),
    right: svg('<path d="m9 18 6-6-6-6"/>'),
    logout: svg('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'),
    sparkles: svg('<path d="m12 3 1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9zM19 3v4M21 5h-4"/>'),
    refresh: svg('<path d="M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5"/>'),
    comment: svg('<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>'),
    bulb: svg('<path d="M15 14c.2-1 .7-1.7 1.5-2.5A5 5 0 0 0 8 8c0 1.3.5 2.5 1.5 3.5.8.8 1.3 1.5 1.5 2.5M9 18h6M10 22h4"/>'),
    trend: svg('<path d="m22 7-8.5 8.5-5-5L2 17M16 7h6v6"/>'),
    repeat: svg('<path d="m17 2 4 4-4 4M3 11v-1a4 4 0 0 1 4-4h14M7 22l-4-4 4-4M21 13v1a4 4 0 0 1-4 4H3"/>'),
    user: svg('<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'),
    history: svg('<path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5M12 7v5l4 2"/>'),
    swap: svg('<path d="M7 4 3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7"/>'),
  };

  /* Account types: cash is physical money; bank and e-wallet are online money. */
  const ACCOUNT_TYPES = {
    cash: { label: "Physical cash", tag: "Cash", online: false },
    bank: { label: "Bank account", tag: "Bank", online: true },
    ewallet: { label: "E-wallet", tag: "E-wallet", online: true },
  };

  window.Kelp = { esc, api, toast, KINDS, ACCOUNT_TYPES, summarize, formatRM, toPeriod, periodRange, shiftPeriod, periodLabel, isValidPeriod, ICONS };
})();
