// Traverse Minds admin dashboard. No framework, no build step.
// All user data is inserted with textContent (never innerHTML), so submitted HTML is shown as text.
// The CSP forbids inline style attributes, so dynamic sizes are set through el.style (CSSOM), never h(..., { style }).

const app = document.getElementById("app");
const state = { user: null, meta: { statuses: [], roles: [] }, newCount: 0, lastLeadsHash: "#/leads" };

const FORM_LABELS = {
  contact: "Contact", newsletter: "Newsletter", rsvp: "Event RSVP", waitlist: "Public Record waitlist",
  "pricing-enquiry": "Pricing enquiry", "bulk-training-quote": "Bulk training quote", "report-download": "Report download",
  "mentorship-school": "Mentorship: school", "mentorship-student": "Mentorship: student", "mentorship-sponsor": "Mentorship: sponsor",
  "careers-application": "Careers application", "call-request": "Intro call request",
};
const formLabel = (f) => FORM_LABELS[f] ?? f;
const FOLLOW_UP_ENGAGEMENT_TYPES = ["LinkedIn Introduction", "Email Introduction", "Virtual Meeting", "Physical Meeting"];
const isAdmin = () => state.user?.role === "admin";
const canEditFunding = () => Boolean(state.user);

// ── tiny DOM helper ──────────────────────────────────────────────────────
function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === "class") el.className = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of children.flat()) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
const svg = (tag, attrs = {}, ...children) => {
  const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  for (const c of children) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
};

const fmtDate = (iso, withTime = true) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}) });
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
function ago(iso) {
  const mins = Math.round((Date.now() - new Date(iso)) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 48) return `${plural(hrs, "hour")} ago`;
  return `${plural(Math.round(hrs / 24), "day")} ago`;
}
const fmtHours = (hrs) => (hrs == null ? "—" : hrs < 1 ? `${Math.max(1, Math.round(hrs * 60))} min` : hrs < 48 ? `${hrs.toFixed(hrs < 10 ? 1 : 0)} h` : `${(hrs / 24).toFixed(1)} days`);
const chip = (status) => h("span", { class: `chip ${status}` }, status);

// ── toast ────────────────────────────────────────────────────────────────
let toastTimer;
function toast(message, kind = "ok") {
  let el = document.getElementById("toast");
  if (!el) document.body.append((el = h("div", { id: "toast", role: "status", "aria-live": "polite" })));
  el.className = `toast ${kind} show`;
  el.textContent = message;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 3200);
}

// ── API ──────────────────────────────────────────────────────────────────
async function api(path, { method = "GET", body } = {}) {
  const res = await fetch(`/admin/api${path}`, {
    method,
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
    credentials: "same-origin",
  });
  const data = res.headers.get("content-type")?.includes("json") ? await res.json() : null;
  if (res.status === 401 && path !== "/login") {
    state.user = null;
    renderLogin("Your session has ended. Please sign in again.");
    throw new Error("unauthenticated");
  }
  if (!res.ok) throw Object.assign(new Error(data?.error ?? `Request failed (${res.status})`), { status: res.status });
  return data;
}

async function loadBadge() {
  try {
    state.newCount = (await api("/badge")).new;
  } catch {
    // The badge is decoration; never let it break a page
  }
}

// ── login ────────────────────────────────────────────────────────────────
function renderLogin(message = "") {
  const error = h("p", { class: "error", role: "alert" }, message);
  const form = h("form", {
    onsubmit: async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const btn = form.querySelector("button");
      btn.disabled = true;
      error.textContent = "";
      try {
        state.user = await api("/login", { method: "POST", body: { email: fd.get("email"), password: fd.get("password") } });
        await boot();
      } catch (err) {
        error.textContent = err.message;
        btn.disabled = false;
      }
    },
  },
    h("label", { class: "field" }, "Email", h("input", { type: "email", name: "email", required: true, autocomplete: "username" })),
    h("label", { class: "field" }, "Password", h("input", { type: "password", name: "password", required: true, autocomplete: "current-password" })),
    h("button", { class: "btn accent", type: "submit" }, "Sign in"),
    error,
  );
  app.replaceChildren(h("div", { class: "login" },
    h("div", { class: "card" },
      h("p", { class: "eyebrow" }, "Traverse Minds Africa"),
      h("h1", {}, "Admin sign in"),
      h("p", { class: "muted" }, "Staff access only."),
      form,
    )));
  form.querySelector("input").focus();
}

// ── shell ────────────────────────────────────────────────────────────────
const NAV = [
  { hash: "#/overview", label: "Overview" },
  { hash: "#/funding", label: "Funding tracker" },
  { hash: "#/leads", label: "Leads", badge: true },
  { hash: "#/users", label: "Users", admin: true },
  { hash: "#/audit", label: "Audit log", admin: true },
  { hash: "#/account", label: "My account" },
];

// The database stays empty until an admin saves or imports the initial dashboard data.
const FUNDING_PREVIEW_KEY = "tm-funding-preview-v2";
const isFundingPreview = () => ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).get("preview") === "1";
const INITIAL_FUNDING_DATA = {
  applications: [],
  copy: {
    title: "TMA Funding Dashboard",
    updatedNote: "Updated 3 Dec 2026",
    statusTitle: "Applications by status", statusName: "Status", statusCount: "Count",
    readinessTitle: "Readiness by area", readinessArea: "Area", readinessScore: "Score", readinessDone: "Done", readinessItems: "Items",
    followUpsTitle: "Follow-ups due (next 8)", followUpDate: "Next follow-up", funder: "Funder / platform", opportunity: "Opportunity", status: "Status",
    programmesTitle: "Programmes to watch (next 8)", checkDate: "Check from", programme: "Programme", expectedWindow: "Expected window", fit: "Fit", checklist: "Checklist",
  },
  metrics: [
    { key: "applications", label: "Applications logged", value: 6, format: "number", tone: "orange" },
    { key: "sent", label: "Sent", value: 3, format: "number", tone: "purple" },
    { key: "live", label: "Live (awaiting / in talks / shortlisted)", value: 2, format: "number", tone: "blue" },
    { key: "awarded", label: "Awarded", value: 0, format: "number", tone: "charcoal" },
    { key: "requested", label: "Requested (USD)", value: 125000, format: "currency", tone: "blue" },
    { key: "awardedUsd", label: "Awarded (USD)", value: 0, format: "currency", tone: "charcoal" },
    { key: "readiness", label: "TMA readiness", value: 0, format: "percent", tone: "orange" },
    { key: "followUps", label: "Follow-ups due in 7 days", value: 1, format: "number", tone: "purple" },
  ],
  statuses: [
    { label: "In plan Stage", count: 3 }, { label: "Sent", count: 0 }, { label: "Awaiting reply", count: 1 },
    { label: "In conversation", count: 1 }, { label: "Shortlisted", count: 0 }, { label: "Awarded", count: 0 },
    { label: "Declined", count: 0 }, { label: "No response", count: 0 },
  ],
  readiness: ["Legal & governance", "Finance", "Policies", "Track record", "Partnerships", "Registrations", "Products"].map((area, i) => ({
    area, checklist: Array.from({ length: [4, 4, 5, 5, 3, 3, 2][i] }, () => ({ label: "", done: false })),
  })),
  followUps: [
    { date: "2026-12-05", funder: "African Union Commission – Africa Think Tank Platform", opportunity: "Partnership enquiry: think-tank database, events, link to digitalisation consortia", status: "In plan Stage" },
    { date: "2026-12-17", funder: "Mozilla Foundation", opportunity: "Fellowship 2027 – letter of intent", status: "In plan Stage" },
  ],
  programmes: [
    { date: "2026-12-01", name: "Africa Think Tank Platform (ATTP) – events, fellowships, think-tank database; later the special fund", window: "No new consortium call announced. Special fund is meant to finance grants to more think tanks later.", fit: "High" },
    { date: "2026-12-01", name: "Africa Digital Rights Fund (ADRF)", window: "No 2026 call seen yet – watch cineasa.org and its team for grants to more think tanks.", fit: "High" },
    { date: "2026-12-15", name: "TEF Entrepreneurship Programme 2027", window: "Likely 1 Jan – 1 Mar 2027 (same pattern 2025 and 2026)", fit: "Medium" },
    { date: "2027-01-15", name: "AID – Responsible AI, Empowering People (incl. AGN network)", window: "Programmes run to 2028 – calls appear without fixed dates", fit: "Medium" },
    { date: "2027-02-15", name: "Code for Africa AI Sandbox seed grants and fellowships", window: "Likely Mar–Apr 2027", fit: "Medium" },
    { date: "2027-03-01", name: "AI Civic Tech Fund (3rd cohort)", window: "Not announced – a third round with a fit in 2027 likely", fit: "Medium" },
    { date: "2027-03-01", name: "FifAfrica 2027 – session proposals and travel support", window: "Session call likely Apr–May 2027", fit: "Medium" },
    { date: "2027-03-15", name: "National Science Week Innovation Challenge", window: "Likely Apr 2027", fit: "Low" },
  ],
};
const money = (n) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 }).format(n || 0);
function fundingTable(headers, rows) {
  return h("div", { class: "table-wrap" }, h("table", {}, h("thead", {}, h("tr", {}, ...headers.map((x) => h("th", {}, x)))), h("tbody", {}, ...rows)));
}
async function loadFundingData() {
  if (isFundingPreview()) {
    const raw = localStorage.getItem(FUNDING_PREVIEW_KEY);
    try {
      const data = raw ? JSON.parse(raw) : structuredClone(INITIAL_FUNDING_DATA);
      data.applications ??= [];
      data.summaries ??= [];
      data.fundingPathways ??= [];
      return { data, saved: Boolean(raw) };
    }
    catch { return { data: structuredClone(INITIAL_FUNDING_DATA), saved: false }; }
  }
  const result = await api("/funding");
  const data = result.data ?? structuredClone(INITIAL_FUNDING_DATA);
  data.applications ??= [];
  data.summaries ??= [];
  data.fundingPathways ??= [];
  return { data, saved: Boolean(result.data), updatedAt: result.updatedAt };
}

async function persistFundingData(data, changedFields = [], expectedUpdatedAt = null) {
  if (isFundingPreview()) {
    localStorage.setItem(FUNDING_PREVIEW_KEY, JSON.stringify(data));
    return { saved: true };
  }
  return api("/funding", { method: "PUT", body: { data, changedFields, expectedUpdatedAt } });
}

function formatFundingDate(iso) {
  if (!iso) return "Add date";
  const date = new Date(`${iso}T12:00:00`);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
function whatsappPhone(value) {
  const digits = String(value || "").replace(/\D/g, "");
  if (digits.startsWith("256") && digits.length === 12) return digits;
  if (digits.startsWith("0") && digits.length === 10) return `256${digits.slice(1)}`;
  if (digits.startsWith("7") && digits.length === 9) return `256${digits}`;
  return digits.length >= 8 && digits.length <= 15 ? digits : "";
}

function fundingEditor(item, key, label, onSave, { type = "text", multiline = false, format, emptyLabel = "Add value", placeholder = emptyLabel, options: choices = [] } = {}) {
  const original = item[key] ?? "";
  const shown = format ? format(original) : (original || emptyLabel);
  if (!canEditFunding()) return h("span", { class: "funding-readonly" }, shown);
  const trigger = h("button", { type: "button", class: "funding-value", "aria-label": `Edit ${label}: ${shown}` }, shown);
  trigger.onclick = () => {
    const control = type === "select"
      ? h("select", { class: "funding-inline-editor", "aria-label": label },
        ...(choices.some((option) => String(option.value) === String(original)) || !original
          ? choices
          : [{ value: original, label: original }, ...choices]).map((option) => h("option", { value: option.value, selected: String(option.value) === String(original) }, option.label)))
      : multiline
      ? h("textarea", { class: "funding-inline-editor multiline", rows: "2", placeholder, "aria-label": label })
      : h("input", { class: "funding-inline-editor", type, value: String(original), placeholder, min: type === "number" ? "0" : null, step: type === "number" ? "1" : null, "aria-label": label });
    if (multiline) control.value = String(original);
    trigger.replaceWith(control);
    control.focus();
    if (type === "text" && !multiline) control.select();
    const cancel = () => { control.value = String(original); control.blur(); };
    control.addEventListener("change", () => onSave(control.value), { once: true });
    control.addEventListener("keydown", (event) => {
      if (event.key === "Escape") { event.preventDefault(); cancel(); }
      if (event.key === "Enter" && (!multiline || event.ctrlKey || event.metaKey)) { event.preventDefault(); control.blur(); }
    });
    control.addEventListener("blur", () => { if (control.isConnected) control.replaceWith(trigger); }, { once: true });
  };
  return trigger;
}

async function renderFunding() {
  const { data, saved, updatedAt } = await loadFundingData();
  const { copy } = data;
  const save = async (changedFields = []) => {
    try {
      await persistFundingData(data, changedFields, updatedAt);
      toast(isFundingPreview() ? "Saved in this browser" : "Saved to shared tracker");
      await route();
    } catch (err) {
      toast(err.message || "Could not save tracker changes", "error");
      await route();
    }
  };
  const adjustMetric = (key, delta) => {
    const metric = data.metrics.find((item) => item.key === key);
    if (!metric || !delta) return;
    metric.value = Math.max(0, Number(metric.value || 0) + delta);
    if (metric.manualValue != null) metric.manualValue = Math.max(0, Number(metric.manualValue || 0) + delta);
  };
  const isLiveStatus = (status) => ["Awaiting reply", "In conversation", "Shortlisted"].includes(status);
  const adjustStatusMetrics = (from, to, requestedUsd = 0) => {
    if (from === to) return;
    if (from === "Sent") adjustMetric("sent", -1);
    if (to === "Sent") adjustMetric("sent", 1);
    if (isLiveStatus(from)) adjustMetric("live", -1);
    if (isLiveStatus(to)) adjustMetric("live", 1);
    if (from === "Awarded") { adjustMetric("awarded", -1); adjustMetric("awardedUsd", -requestedUsd); }
    if (to === "Awarded") { adjustMetric("awarded", 1); adjustMetric("awardedUsd", requestedUsd); }
  };
  const dueWithinWeek = (dateValue) => {
    if (!dateValue) return false;
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const limit = new Date(today); limit.setDate(limit.getDate() + 7);
    const date = new Date(`${dateValue}T00:00:00`);
    return !Number.isNaN(date.getTime()) && date <= limit;
  };
  const recalculateMetric = (key) => {
    const metric = data.metrics.find((item) => item.key === key);
    if (metric) delete metric.manualValue;
  };
  const edit = (item, key, label, options = {}) => fundingEditor(item, key, label,
    (value) => { item[key] = options.type === "number" ? Math.max(0, Number(value) || 0) : value; save([label]); }, options);
  const contactEmails = (item, key, label) => {
    const emails = String(item[key] || "").split(/[;,\s]+/).map((email) => email.trim()).filter((email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email));
    return h("div", { class: "tracker-contact-links" },
      ...emails.map((email) => h("a", { href: `mailto:${email}` }, email)),
      edit(item, key, label, { emptyLabel: "Add email(s)" }));
  };
  const sourceLinks = (item, key, label) => {
    const links = String(item[key] || "").split(/\n+/).map((line) => {
      const match = line.trim().match(/^(.*?)\s*\|\s*(https:\/\/\S+)$/i);
      const url = match ? match[2] : line.trim();
      if (!/^https:\/\//i.test(url)) return null;
      return { label: match?.[1]?.trim() || url, url };
    }).filter(Boolean);
    return h("div", { class: "tracker-contact-links" },
      ...links.map((link) => h("a", { href: link.url, target: "_blank", rel: "noopener noreferrer" }, link.label)),
      edit(item, key, label, { multiline: true, emptyLabel: "Add links" }));
  };
  const editCopy = (key, label, options) => edit(copy, key, label, options);
  const applicationStatusOptions = data.statuses.map((row) => ({ value: row.label, label: row.label }));
  const changeApplicationStatus = (application, status) => {
    const previous = application.status || "";
    if (previous === status) return;
    const previousCount = data.statuses.find((row) => row.label === previous);
    const nextCount = data.statuses.find((row) => row.label === status);
    if (previousCount) previousCount.count = Math.max(0, Number(previousCount.count) - 1);
    if (nextCount) nextCount.count = Number(nextCount.count) + 1;
    adjustStatusMetrics(previous, status, Number(application.requestedUsd) || 0);
    application.status = status;
    if (application.id) data.followUps.filter((row) => row.applicationId === application.id).forEach((row) => { row.status = status; });
  };
  const editApplication = (application, key, label, options = {}) => fundingEditor(application, key, label, (value) => {
    if (["date", "funder", "opportunity", "status"].includes(key) && !value.trim()) return toast(`${label} is required.`, "error");
    if (key === "status") changeApplicationStatus(application, value);
    else {
      application[key] = value;
      if (application.detailsPending && ["funder", "opportunity"].includes(key)
        && !application.funder.startsWith("Application details pending ")
        && application.opportunity !== "Funder and opportunity details pending") delete application.detailsPending;
      if (["funder", "opportunity"].includes(key) && application.id) {
        data.followUps.filter((row) => row.applicationId === application.id).forEach((row) => { row[key] = value; });
      }
    }
    save([label, ...(key === "status" ? ["application status counts", "linked follow-ups"] : [])]);
  }, options);
  const editApplicationAmount = (application) => fundingEditor(application, "requestedUsd", "Requested amount in USD", (value) => {
    const amount = Math.max(0, Number(value) || 0);
    const delta = amount - (Number(application.requestedUsd) || 0);
    application.requestedUsd = amount;
    adjustMetric("requested", delta);
    if (application.status === "Awarded") adjustMetric("awardedUsd", delta);
    save(["Requested amount", "linked dashboard totals"]);
  }, { type: "number", format: money });
  const editFollowUp = (followUp, key, label, options = {}) => fundingEditor(followUp, key, label, (value) => {
    if (["funder", "opportunity", "status"].includes(key) && !value.trim()) return toast(`${label} is required.`, "error");
    const application = data.applications.find((row) => row.id && row.id === followUp.applicationId);
    const wasDue = key === "date" && dueWithinWeek(followUp.date);
    if (key === "status" && application) changeApplicationStatus(application, value);
    else {
      followUp[key] = value;
      if (key === "date") {
        const isDue = dueWithinWeek(value);
        if (wasDue !== isDue) adjustMetric("followUps", isDue ? 1 : -1);
      }
      if (["funder", "opportunity"].includes(key) && application) {
        application[key] = value;
        data.followUps.filter((row) => row.applicationId === application.id).forEach((row) => { row[key] = value; });
      }
    }
    save([label, ...(application ? ["linked application"] : [])]);
  }, options);
  const addApplication = (row) => {
    row.id = crypto.randomUUID();
    data.applications.push(row);
    const status = data.statuses.find((item) => item.label === row.status);
    if (status) status.count = Number(status.count) + 1;
    adjustMetric("applications", 1);
    adjustMetric("requested", Number(row.requestedUsd) || 0);
    adjustStatusMetrics("", row.status, Number(row.requestedUsd) || 0);
    save(["add application", "application status counts", "linked dashboard totals"]);
  };
  const removeApplication = (application) => {
    data.applications.splice(data.applications.indexOf(application), 1);
    const status = data.statuses.find((item) => item.label === application.status);
    if (status) status.count = Math.max(0, Number(status.count) - 1);
    data.followUps.filter((row) => row.applicationId === application.id).forEach((row) => { delete row.applicationId; });
    adjustMetric("applications", -1);
    adjustMetric("requested", -(Number(application.requestedUsd) || 0));
    adjustStatusMetrics(application.status, "", Number(application.requestedUsd) || 0);
    save(["remove application", "application status counts", "linked dashboard totals"]);
  };
  const metricValue = (metric) => {
    if (metric.manualValue != null) return Number(metric.manualValue) || 0;
    if (metric.key === "live") return data.statuses.filter((s) => isLiveStatus(s.label)).reduce((sum, s) => sum + Number(s.count || 0), 0);
    if (metric.key === "awarded") return data.statuses.filter((s) => s.label === "Awarded").reduce((sum, s) => sum + Number(s.count || 0), 0);
    if (metric.key === "readiness") {
      const all = data.readiness.flatMap((r) => r.checklist || []);
      return all.length ? Math.round(all.filter((item) => item.done).length / all.length * 100) : 0;
    }
    if (metric.key === "followUps") {
      return data.followUps.filter((followUp) => dueWithinWeek(followUp.date)).length;
    }
    return metric.value;
  };
  const displayMetric = (metric, value) => metric.format === "currency" ? money(value) : metric.format === "percent" ? `${value}%` : String(value);
  const metricCard = (metric) => h("div", { class: `funding-stat ${metric.tone}` },
    edit(metric, "label", `${metric.label} label`),
    fundingEditor({ manualValue: metricValue(metric) }, "manualValue", metric.label,
      (value) => { metric.manualValue = Math.max(0, Number(value) || 0); save([metric.label]); },
      { type: "number", format: (value) => displayMetric(metric, value) }),
    canEditFunding() && metric.manualValue != null && ["live", "awarded", "readiness", "followUps"].includes(metric.key)
      ? h("button", { class: "btn link small", onclick: () => { delete metric.manualValue; save([`${metric.label} calculated value`]); } }, "Use calculated") : null);
  const addRow = (rows, newRow) => { rows.push(newRow); save(["add row"]); };
  const removeRow = (rows, row) => { rows.splice(rows.indexOf(row), 1); save(["remove row"]); };
  const addFollowUp = (row) => {
    data.followUps.push(row);
    if (row.applicationId) {
      const application = data.applications.find((item) => item.id === row.applicationId);
      if (application) changeApplicationStatus(application, row.status);
    }
    if (dueWithinWeek(row.date)) adjustMetric("followUps", 1);
    save(["add follow-up", "linked application", "follow-up KPI"]);
  };
  const addSummary = (row) => {
    data.summaries ??= [];
    data.summaries.push(row);
    save(["add engagement summary"]);
  };
  const addFundingPathway = (row) => {
    data.fundingPathways ??= [];
    data.fundingPathways.push(row);
    save(["add funding pathway"]);
  };
  const removeFollowUp = (row) => {
    data.followUps.splice(data.followUps.indexOf(row), 1);
    if (dueWithinWeek(row.date)) adjustMetric("followUps", -1);
    save(["remove follow-up", "follow-up KPI"]);
  };
  const addStatus = (row) => {
    row.label = row.label.trim();
    if (data.statuses.some((item) => item.label.toLowerCase() === row.label.toLowerCase())) return toast("That status already exists.", "error");
    addRow(data.statuses, row);
  };
  const editStatusLabel = (status) => fundingEditor(status, "label", "Status name", (value) => {
    const label = value.trim();
    if (!label) return toast("Status name is required.", "error");
    if (data.statuses.some((item) => item !== status && item.label.toLowerCase() === label.toLowerCase())) return toast("That status already exists.", "error");
    const previous = status.label;
    data.applications.filter((application) => application.status === previous).forEach((application) => {
      adjustStatusMetrics(previous, label, Number(application.requestedUsd) || 0);
      application.status = label;
    });
    data.followUps.filter((followUp) => followUp.status === previous).forEach((followUp) => { followUp.status = label; });
    status.label = label;
    save(["status name", "linked applications", "linked follow-ups"]);
  });
  const removeStatus = (status) => {
    if (Number(status.count) > 0 || data.applications.some((row) => row.status === status.label) || data.followUps.some((row) => row.status === status.label)) {
      return toast("Change or clear this status on its records before removing it.", "error");
    }
    removeRow(data.statuses, status);
  };
  const editStatusCount = (status) => fundingEditor(status, "count", `${status.label} count`, (value) => {
    const count = Math.max(0, Number(value) || 0);
    const delta = count - (Number(status.count) || 0);
    status.count = count;
    if (status.label === "Sent") adjustMetric("sent", delta);
    if (isLiveStatus(status.label)) adjustMetric("live", delta);
    if (status.label === "Awarded") adjustMetric("awarded", delta);
    save([`${status.label} count`, "linked dashboard totals"]);
  }, { type: "number" });
  const editRequiredText = (item, key, label, options = {}) => fundingEditor(item, key, label, (value) => {
    if (!value.trim()) return toast(`${label} is required.`, "error");
    item[key] = value;
    if (key === "label" && item.done != null) recalculateMetric("readiness");
    save([label]);
  }, options);
  const removeChecklistItem = (items, item) => {
    items.splice(items.indexOf(item), 1);
    recalculateMetric("readiness");
    save(["remove checklist item", "readiness score"]);
  };
  const removeReadinessArea = (area) => {
    data.readiness.splice(data.readiness.indexOf(area), 1);
    recalculateMetric("readiness");
    save(["remove readiness area", "readiness score"]);
  };
  const openFundingForm = (title, fields, onSubmit) => {
    const controls = {};
    const dialog = h("dialog", { class: "funding-dialog" });
    const form = h("form", { class: "funding-dialog-form", onsubmit: (event) => {
      event.preventDefault();
      const invalid = fields.find((field) => field.required && !controls[field.key].value.trim());
      if (invalid) {
        controls[invalid.key].focus();
        controls[invalid.key].reportValidity();
        return;
      }
      const values = Object.fromEntries(fields.map((field) => [field.key, field.type === "number" ? Math.max(0, Number(controls[field.key].value) || 0) : controls[field.key].value.trim()]));
      dialog.close();
      onSubmit(values);
    } },
      h("div", { class: "funding-dialog-head" }, h("h2", {}, title), h("button", { type: "button", class: "funding-dialog-close", "aria-label": "Close dialog", onclick: () => dialog.close() }, "×")),
      h("div", { class: "funding-dialog-fields" }, ...fields.map((field) => {
        const control = field.type === "select"
          ? h("select", { name: field.key, required: field.required, "aria-label": field.label }, ...(field.options || []).map((option) => h("option", { value: option.value, selected: option.value === field.value }, option.label)))
          : field.multiline
            ? h("textarea", { name: field.key, rows: 3, required: field.required, "aria-label": field.label })
            : h("input", { type: field.type || "text", name: field.key, min: field.type === "number" ? "0" : null, step: field.type === "number" ? "1" : null, value: field.value ?? "", required: field.required, "aria-label": field.label });
        controls[field.key] = control;
        if (field.onChange) control.addEventListener("change", () => field.onChange(control.value, controls));
        if (field.type === "hidden") return control;
        return h("label", { class: "funding-dialog-field" }, h("span", {}, `${field.label}${field.required ? " *" : ""}`), control);
      })),
      h("div", { class: "funding-dialog-actions" }, h("button", { type: "button", class: "btn secondary", onclick: () => dialog.close() }, "Cancel"), h("button", { type: "submit", class: "btn accent" }, "Add")));
    dialog.append(form);
    dialog.addEventListener("close", () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
    const focusField = fields.find((field) => field.focus) ?? fields[0];
    focusField && controls[focusField.key].focus();
  };
  const importData = async (file) => {
    try {
      const parsed = JSON.parse(await file.text());
      const imported = parsed.data ?? parsed;
      const textField = (value) => typeof value === "string";
      const numberField = (value) => Number.isFinite(Number(value)) && Number(value) >= 0;
      const valid = imported && typeof imported === "object" && !Array.isArray(imported)
        && ["metrics", "statuses", "readiness", "applications", "followUps", "programmes"].every((key) => Array.isArray(imported[key]))
        && imported.copy && typeof imported.copy === "object" && !Array.isArray(imported.copy)
        && (imported.summaries == null || (Array.isArray(imported.summaries) && imported.summaries.every((row) => row && [row.organization, row.contactName, row.category, row.summary, row.nextStep].every(textField) && (row.date == null || textField(row.date)))))
        && (imported.fundingPathways == null || (Array.isArray(imported.fundingPathways) && imported.fundingPathways.every((row) => row && [row.tier, row.opportunity, row.amountBand, row.stage, row.tmaReadiness, row.gapsNextStep].every(textField))))
        && Object.values(imported.copy).every(textField)
        && imported.metrics.every((row) => row && textField(row.key) && textField(row.label) && textField(row.tone) && ["number", "currency", "percent"].includes(row.format) && numberField(row.value) && (row.manualValue == null || numberField(row.manualValue)))
        && imported.statuses.every((row) => row && textField(row.label) && numberField(row.count))
        && imported.readiness.every((row) => row && textField(row.area) && Array.isArray(row.checklist) && row.checklist.every((item) => item && textField(item.label) && typeof item.done === "boolean"))
        && imported.applications.every((row) => row && [row.funder, row.opportunity, row.status, row.nextActionDate].every(textField) && (row.submittedDate == null || textField(row.submittedDate)) && numberField(row.requestedUsd) && (row.id == null || textField(row.id)))
        && imported.followUps.every((row) => row && [row.date, row.funder, row.opportunity, row.status].every(textField) && (row.engagementType == null || (textField(row.engagementType) && (!row.engagementType || FOLLOW_UP_ENGAGEMENT_TYPES.includes(row.engagementType)))) && (row.contactName == null || textField(row.contactName)) && (row.phone == null || textField(row.phone)) && (!row.applicationId || (textField(row.applicationId) && imported.applications.some((application) => application.id === row.applicationId))))
        && imported.programmes.every((row) => row && [row.date, row.name, row.window, row.fit].every(textField));
      if (!valid) throw new Error("This file is not a valid funding tracker export.");
      await persistFundingData(imported, ["import"], updatedAt);
      toast("Tracker imported");
      await route();
    } catch (err) { toast(err.message || "Could not import tracker file", "error"); await route(); }
  };
  const exportData = () => {
    const blob = new Blob([JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), data }, null, 2)], { type: "application/json" });
    const link = h("a", { href: URL.createObjectURL(blob), download: "tma-funding-tracker.json" });
    link.click();
    URL.revokeObjectURL(link.href);
  };
  const resetTracker = async () => {
    if (!confirm("Reset all tracker data to its initial values? Current changes will be replaced.")) return;
    try {
      if (isFundingPreview()) localStorage.removeItem(FUNDING_PREVIEW_KEY);
      else await api("/funding", { method: "DELETE" });
      toast("Tracker reset to initial values");
      await route();
    } catch (err) { toast(err.message || "Could not restore tracker", "error"); await route(); }
  };
  const applicationsMetric = data.metrics.find((metric) => metric.key === "applications");
  const sentMetric = data.metrics.find((metric) => metric.key === "sent");
  const appCount = applicationsMetric ? metricValue(applicationsMetric) : 0;
  const unlistedApplicationCount = Math.max(0, Number(appCount) - data.applications.length);
  const pendingApplicationDetails = data.applications.filter((application) => application.detailsPending).length;
  const sentHeadline = sentMetric ? metricValue(sentMetric) : 0;
  const saveSnapshot = async () => {
    try {
      await persistFundingData(data, ["save current data"], updatedAt);
      toast(isFundingPreview() ? "Saved in this browser" : "Saved to shared tracker");
      await route();
    } catch (err) { toast(err.message || "Could not save tracker", "error"); }
  };
  const statusRows = data.statuses.map((row) => h("tr", {},
    h("td", {}, editStatusLabel(row)),
    h("td", { class: "num" }, editStatusCount(row)),
    h("td", {}, canEditFunding() ? h("button", { class: "btn link", onclick: () => removeStatus(row), "aria-label": `Remove ${row.label} status` }, "Remove") : null)));
  const statusCard = h("section", { class: "card flush" },
    h("div", { class: "card-head" }, editCopy("statusTitle", "Status section title"), canEditFunding() ? h("button", { class: "btn secondary small", onclick: () => openFundingForm("Add status", [{ key: "label", label: "Status name", required: true }, { key: "count", label: "Count", type: "number", value: 0 }], addStatus) }, "Add status") : null),
    fundingTable([editCopy("statusName", "Status column label"), editCopy("statusCount", "Count column label"), ""], statusRows));
  const fundingBarChart = (title, rows, maxValue, ticks, formatValue = (value) => String(value)) => {
    const items = rows.map(({ label, value }) => {
      const track = h("div", { class: "funding-chart-track", role: "meter", "aria-label": `${label}: ${formatValue(value)}`, "aria-valuemin": "0", "aria-valuemax": String(maxValue), "aria-valuenow": String(value) });
      const bar = h("div", { class: "funding-chart-bar" });
      bar.style.width = `${Math.max(0, Math.min(100, Number(value) / maxValue * 100))}%`;
      track.append(bar);
      return h("div", { class: "funding-chart-row" }, h("span", { class: "funding-chart-label" }, label), track, h("span", { class: "funding-chart-value" }, formatValue(value)));
    });
    return h("section", { class: "card funding-chart-card" }, h("h2", {}, title), h("div", { class: "funding-chart-rows" }, ...items),
      h("div", { class: `funding-chart-axis ticks-${ticks.length}` }, ...ticks.map((tick) => h("span", {}, formatValue(tick)))));
  };
  const statusMax = Math.max(3, ...data.statuses.map((row) => Number(row.count) || 0));
  const statusTicks = [...new Set([0, Math.ceil(statusMax / 3), Math.ceil(statusMax * 2 / 3), statusMax])];
  const statusChart = fundingBarChart("Applications by status", data.statuses.map((row) => ({ label: row.label, value: Number(row.count) || 0 })), statusMax, statusTicks);

  const applicationRows = data.applications.map((row) => h("tr", {},
    h("td", {}, editApplication(row, "funder", "Funder / platform")),
    h("td", {}, editApplication(row, "opportunity", "Opportunity", { multiline: true })),
    h("td", {}, sourceLinks(row, "links", "Application links")),
    h("td", { class: "num" }, editApplicationAmount(row)),
    h("td", {}, editApplication(row, "status", "Application status", { type: "select", options: applicationStatusOptions })),
    h("td", {}, edit(row, "submittedDate", "Submitted date", { type: "date", format: formatFundingDate })),
    h("td", {}, edit(row, "nextActionDate", "Next action date", { type: "date", format: formatFundingDate })),
    h("td", {}, canEditFunding() ? h("button", { class: "btn link", onclick: () => removeApplication(row), "aria-label": `Remove ${row.funder || "application"}` }, "Remove") : null)));
  const applicationsCard = h("section", { class: "card flush funding-wide applications-card" },
    h("div", { class: "card-head" }, h("h2", {}, "Applications log"), canEditFunding() ? h("button", { class: "btn secondary small", onclick: () => openFundingForm("Add application", [{ key: "funder", label: "Funder / platform", required: true }, { key: "opportunity", label: "Opportunity", multiline: true, required: true }, { key: "links", label: "Application or reference links", multiline: true, placeholder: "One per line: Link title | https://..." }, { key: "requestedUsd", label: "Requested amount (USD)", type: "number", value: 0 }, { key: "status", label: "Status", type: "select", value: applicationStatusOptions[0]?.value ?? "", options: applicationStatusOptions, required: true }, { key: "submittedDate", label: "Submitted date", type: "date" }, { key: "nextActionDate", label: "Next action date", type: "date" }], addApplication) }, "Add application") : null),
    pendingApplicationDetails ? h("p", { class: "funding-data-note" }, `${pendingApplicationDetails} rows are placeholders from the original summary. Replace their funder and opportunity details when available.`)
      : unlistedApplicationCount ? h("p", { class: "funding-data-note" }, `${unlistedApplicationCount} applications are included in the dashboard total but don’t have individual entries in this log yet.`) : null,
    data.applications.length ? fundingTable(["Funder / platform", "Opportunity", "Link", "Requested (USD)", "Status", "Submitted", "Next action", ""], applicationRows) : h("p", { class: "muted funding-empty" }, "No applications recorded yet. Add an application to begin tracking individual opportunities."));

  const readinessRows = data.readiness.map((row) => {
    const items = row.checklist || (row.checklist = []);
    const doneCount = items.filter((item) => item.done).length;
    const namedCount = items.filter((item) => item.label?.trim()).length;
    const taskRows = items.map((item, index) => h("div", { class: "checklist-item" },
      h("input", { type: "checkbox", checked: item.done, disabled: !canEditFunding() || !item.label?.trim(), title: item.label?.trim() ? "Mark task complete" : "Add a task name before marking it complete", "aria-label": `${row.area} checklist item ${index + 1}`, onchange: (e) => { item.done = e.target.checked; recalculateMetric("readiness"); save([`${row.area} checklist`]); } }),
      editRequiredText(item, "label", `${row.area} checklist item ${index + 1}`, { multiline: true, emptyLabel: "Name this task", placeholder: "Enter task name" }),
      canEditFunding() ? h("button", { class: "btn link", onclick: () => removeChecklistItem(items, item), "aria-label": "Remove checklist item" }, "Remove") : null));
    const checklist = h("details", { class: "checklist-detail" },
      h("summary", {}, `${namedCount} of ${items.length} tasks named`), ...taskRows,
      canEditFunding() ? h("button", { class: "btn secondary small", onclick: () => openFundingForm("Add checklist item", [{ key: "label", label: "Checklist item", multiline: true, required: true }], ({ label }) => { items.push({ label, done: false }); recalculateMetric("readiness"); save([`${row.area} checklist`, "readiness score"]); }) }, "Add checklist item") : null);
    return h("tr", {}, h("td", {}, editRequiredText(row, "area", "Readiness area")),
      h("td", { class: "num" }, `${items.length ? Math.round(doneCount / items.length * 100) : 0}%`),
      h("td", { class: "num" }, doneCount), h("td", { class: "num" }, items.length), h("td", {}, checklist),
      h("td", {}, canEditFunding() ? h("button", { class: "btn link", onclick: () => removeReadinessArea(row), "aria-label": `Remove ${row.area} readiness area` }, "Remove") : null));
  });
  const readinessCard = h("section", { class: "card flush readiness-card" },
    h("div", { class: "card-head" }, editCopy("readinessTitle", "Readiness section title"), canEditFunding() ? h("button", { class: "btn secondary small", onclick: () => openFundingForm("Add readiness area", [{ key: "area", label: "Area name", required: true }], ({ area }) => addRow(data.readiness, { area, checklist: [] })) }, "Add area") : null),
    h("p", { class: "funding-hint" }, "Name each task in an area, then mark it complete. Progress updates from completed tasks."),
    fundingTable([editCopy("readinessArea", "Readiness area column"), editCopy("readinessScore", "Readiness score column"), editCopy("readinessDone", "Done column"), editCopy("readinessItems", "Items column"), editCopy("checklist", "Checklist column"), ""], readinessRows));
  const readinessChart = fundingBarChart("TMA readiness by area", data.readiness.map((row) => {
    const items = row.checklist || [];
    return { label: row.area, value: items.length ? Math.round(items.filter((item) => item.done).length / items.length * 100) : 0 };
  }), 100, [0, 25, 50, 75, 100], (value) => `${value}%`);

  data.applications.forEach((row) => { row.id ||= crypto.randomUUID(); });
  const applicationLinkOptions = [
    { value: "", label: "No application linked" },
    ...data.applications.map((row) => ({ value: row.id, label: `${row.funder || "Unnamed funder"} — ${row.opportunity || "Unnamed opportunity"}`, row })),
  ];
  const sortedByDate = (rows, key) => rows.map((row, index) => ({ row, index })).sort((a, b) => {
    const aDate = a.row[key] || "9999-12-31";
    const bDate = b.row[key] || "9999-12-31";
    return aDate.localeCompare(bDate) || a.index - b.index;
  }).map(({ row }) => row);
  const followUpTable = (rows) => fundingTable([
    editCopy("followUpDate", "Follow-up date column"), editCopy("funder", "Funder column"),
    editCopy("opportunity", "Opportunity column"), "Engagement category", editCopy("status", "Status column"), "Contact", "WhatsApp number", "Linked application", "",
  ], rows.map((row) => {
    const linkedApp = () => fundingEditor({ applicationId: row.applicationId || "" }, "applicationId", "Linked application", (id) => {
      const application = data.applications.find((item) => item.id === id);
      if (application) {
        row.applicationId = application.id;
        row.funder = application.funder;
        row.opportunity = application.opportunity;
        row.status = application.status;
      } else delete row.applicationId;
      save(["follow-up application link", "linked fields"]);
    }, {
      type: "select", options: applicationLinkOptions,
      format: (id) => applicationLinkOptions.find((option) => option.value === id)?.label ?? "No application linked",
    });
    return h("tr", {},
      h("td", {}, editFollowUp(row, "date", "Follow-up date", { type: "date", format: formatFundingDate })),
      h("td", {}, editFollowUp(row, "funder", "Funder / platform")), h("td", {}, editFollowUp(row, "opportunity", "Opportunity", { multiline: true })),
      h("td", {}, editFollowUp(row, "engagementType", "Engagement category", { type: "select", emptyLabel: "Choose category", options: [{ value: "", label: "Choose category" }, ...FOLLOW_UP_ENGAGEMENT_TYPES.map((value) => ({ value, label: value }))] })),
      h("td", {}, editFollowUp(row, "status", "Follow-up status", { type: "select", options: applicationStatusOptions })),
      h("td", {}, editFollowUp(row, "contactName", "Contact name", { emptyLabel: "Add contact" })),
      h("td", {}, editFollowUp(row, "phone", "WhatsApp number", { emptyLabel: "Add number" }), row.phone ? h("a", {
        class: "btn secondary small", href: `https://wa.me/${whatsappPhone(row.phone)}?text=${encodeURIComponent(`Hello${row.contactName ? ` ${row.contactName}` : ""}, this is Traverse Minds Africa. A reminder about our follow-up with ${row.funder} on ${formatFundingDate(row.date)} regarding ${row.opportunity}. We look forward to speaking with you.`)}`,
        target: "_blank", rel: "noopener noreferrer", onclick: (event) => { if (!whatsappPhone(row.phone)) { event.preventDefault(); toast("Enter a valid WhatsApp number first.", "error"); } },
      }, "Send reminder") : null),
      h("td", {}, linkedApp()),
      h("td", {}, canEditFunding() ? h("button", { class: "btn link", onclick: () => removeFollowUp(row), "aria-label": "Remove follow-up" }, "Remove") : null));
  }));
  const sortedFollowUps = sortedByDate(data.followUps, "date");
  const followUpsNext = sortedFollowUps.slice(0, 8);
  const followUpsLater = sortedFollowUps.slice(8);
  const followUpOptions = [
    ...data.applications.map((row) => ({ value: `application:${row.id}`, label: `Application · ${row.funder || "Unnamed funder"} — ${row.opportunity || "Unnamed opportunity"}`, row })),
    ...data.followUps.map((row, index) => ({ value: `followup:${index}`, label: `Existing follow-up · ${row.funder || "Unnamed funder"} — ${row.opportunity || "Unnamed opportunity"}`, row })),
  ];
  const followUpSource = [{ value: "manual", label: "Manual entry (type details below)" }, ...followUpOptions];
  const followUpsCard = h("section", { class: "card flush funding-wide followups-card" },
    h("div", { class: "card-head" }, editCopy("followUpsTitle", "Follow-ups section title"), canEditFunding() ? h("button", { class: "btn secondary small", onclick: () => openFundingForm("Add follow-up", [
      { key: "source", label: "Link to an application (optional)", type: "select", value: "manual", options: followUpSource, onChange: (value, controls) => {
        const selected = followUpOptions.find((option) => option.value === value)?.row;
        if (!selected) {
          controls.applicationId.value = "";
          controls.funder.value = "";
          controls.opportunity.value = "";
          controls.status.value = applicationStatusOptions[0]?.value ?? "";
          return;
        }
        if (selected) {
          controls.funder.value = selected.funder || "";
          controls.opportunity.value = selected.opportunity || "";
          controls.status.value = selected.status || "";
          controls.applicationId.value = selected.id || selected.applicationId || "";
        }
      } },
      { key: "date", label: "Next follow-up", type: "date", required: true }, { key: "funder", label: "Funder / platform", required: true, focus: true },
      { key: "opportunity", label: "Opportunity", multiline: true, required: true },
      { key: "engagementType", label: "Engagement category", type: "select", value: "", options: [{ value: "", label: "Choose category" }, ...FOLLOW_UP_ENGAGEMENT_TYPES.map((value) => ({ value, label: value }))], required: true },
      { key: "status", label: "Status", type: "select", value: applicationStatusOptions[0]?.value ?? "", options: applicationStatusOptions, required: true },
      { key: "contactName", label: "Contact name (optional)" }, { key: "phone", label: "WhatsApp number (optional)", type: "tel", placeholder: "+256 7xx xxx xxx" },
      { key: "applicationId", type: "hidden", value: "" },
    ], ({ source, ...row }) => addFollowUp(row)) }, "Add follow-up") : null),
    followUpTable(followUpsNext),
    followUpsLater.length ? h("details", { class: "later-rows" }, h("summary", {}, `Later follow-ups (${followUpsLater.length})`), followUpTable(followUpsLater)) : null);

  const programmeRows = sortedByDate(data.programmes, "date").map((row) => h("tr", {},
    h("td", {}, editRequiredText(row, "date", "Programme check date", { type: "date", format: formatFundingDate })),
    h("td", {}, editRequiredText(row, "name", "Programme name", { multiline: true })), h("td", {}, edit(row, "window", "Expected window", { multiline: true })),
    h("td", {}, edit(row, "fit", "Programme fit")),
    h("td", {}, canEditFunding() ? h("button", { class: "btn link", onclick: () => removeRow(data.programmes, row), "aria-label": "Remove programme" }, "Remove") : null)));
  const programmesNext = programmeRows.slice(0, 8);
  const programmesLater = programmeRows.slice(8);
  const programmeTable = (rows) => fundingTable([editCopy("checkDate", "Programme date column"), editCopy("programme", "Programme column"), editCopy("expectedWindow", "Expected window column"), editCopy("fit", "Fit column"), ""], rows);
  const programmesCard = h("section", { class: "card flush funding-wide" },
    h("div", { class: "card-head" }, editCopy("programmesTitle", "Programmes section title"), canEditFunding() ? h("button", { class: "btn secondary small", onclick: () => openFundingForm("Add programme", [{ key: "date", label: "Check from", type: "date", required: true }, { key: "name", label: "Programme", multiline: true, required: true }, { key: "window", label: "Expected window", multiline: true }, { key: "fit", label: "Fit" }], (row) => addRow(data.programmes, row)) }, "Add programme") : null),
    programmeTable(programmesNext),
    programmesLater.length ? h("details", { class: "later-rows" }, h("summary", {}, `Later programmes (${programmesLater.length})`), programmeTable(programmesLater)) : null);
  data.funderWebsites ??= {};
  const funderKey = (name) => String(name || "").trim().toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
  const funderGroups = new Map();
  const ensureFunderGroup = (name) => {
    const cleanName = String(name || "").trim();
    if (!cleanName) return null;
    const key = funderKey(cleanName);
    if (!funderGroups.has(key)) funderGroups.set(key, { key, name: cleanName, count: 0, statuses: new Set(), submitted: [] });
    return funderGroups.get(key);
  };
  data.applications.forEach((application) => {
    if (application.detailsPending) return;
    const group = ensureFunderGroup(application.funder);
    group.count += 1;
    if (application.status) group.statuses.add(application.status);
    if (application.submittedDate) group.submitted.push(application.submittedDate);
  });
  data.followUps.forEach((row) => ensureFunderGroup(row.funder));
  data.summaries.forEach((row) => ensureFunderGroup(row.organization));
  const websiteLinks = (group) => {
    const website = data.funderWebsites[group.key] || "";
    const validLink = /^https:\/\/\S+$/i.test(website);
    return h("div", { class: "tracker-contact-links" },
      validLink ? h("a", { href: website, target: "_blank", rel: "noopener noreferrer" }, "Visit website") : null,
      fundingEditor({ website }, "website", `${group.name} website`, (value) => {
        const next = value.trim();
        if (next && !/^https:\/\/\S+$/i.test(next)) return toast("Enter a full website address starting with https://", "error");
        data.funderWebsites[group.key] = next;
        save([`${group.name} website`]);
      }, { emptyLabel: "Add website", placeholder: "https://example.org" }));
  };
  const funderRows = [...funderGroups.values()].sort((a, b) => a.name.localeCompare(b.name)).map((group) => h("tr", {},
    h("td", {}, group.name),
    h("td", {}, websiteLinks(group)),
    h("td", { class: "num" }, String(group.count)),
    h("td", {}, [...group.statuses].sort().join(", ") || "—"),
    h("td", {}, group.submitted.length ? formatFundingDate(group.submitted.sort().at(-1)) : "—")));
  const fundersCard = h("section", { class: "card flush funding-wide funders-card" },
    h("div", { class: "card-head" }, h("h2", {}, "Funders"), h("span", { class: "muted" }, `${funderGroups.size} funders`)),
    funderRows.length ? fundingTable(["Funder / platform", "Website", "Applications", "Pipeline status", "Latest submission"], funderRows)
      : h("p", { class: "muted funding-empty" }, "Funders will appear here as you add them to the applications log. Add targeted funders there with an In plan Stage status."));
  data.summaries ??= [];
  const summaryCategories = ["Meeting brief", "Contact update", "Application opportunity", "Meeting request", "Other"];
  const summariesCard = h("section", { class: "card flush funding-wide summaries-card" },
    h("div", { class: "card-head" }, h("div", {}, h("h2", {}, "Engagement summaries"), h("p", { class: "funding-hint" }, "Meeting briefs, contact updates, and opportunity notes with their next actions.")),
      canEditFunding() ? h("button", { class: "btn secondary small", onclick: () => openFundingForm("Add summary", [
        { key: "date", label: "Date", type: "date" }, { key: "organization", label: "Funder / organization", required: true, focus: true },
        { key: "contactName", label: "Contact" }, { key: "contactEmail", label: "Contact email(s)", placeholder: "Separate multiple emails with semicolons" },
        { key: "links", label: "Reference links", multiline: true, placeholder: "One per line: Link title | https://..." },
        { key: "category", label: "Summary type", type: "select", value: summaryCategories[0], options: summaryCategories.map((value) => ({ value, label: value })) },
        { key: "summary", label: "Summary", multiline: true, required: true }, { key: "nextStep", label: "Next step", multiline: true },
      ], addSummary) }, "Add summary") : null),
    data.summaries.length ? fundingTable(["Date", "Funder / organization", "Contact", "Email", "Links", "Type", "Summary", "Next step", ""], data.summaries.map((row) => h("tr", {},
      h("td", {}, edit(row, "date", "Summary date", { type: "date", format: formatFundingDate, emptyLabel: "Add date" })),
      h("td", {}, edit(row, "organization", "Funder or organization")), h("td", {}, edit(row, "contactName", "Contact", { emptyLabel: "Add contact" })),
      h("td", {}, contactEmails(row, "contactEmail", "Contact email(s)")), h("td", {}, sourceLinks(row, "links", "Reference links")),
      h("td", {}, edit(row, "category", "Summary type", { type: "select", options: summaryCategories.map((value) => ({ value, label: value })) })),
      h("td", {}, edit(row, "summary", "Summary", { multiline: true, emptyLabel: "Add summary" })),
      h("td", {}, edit(row, "nextStep", "Next step", { multiline: true, emptyLabel: "Add next step" })),
      h("td", {}, canEditFunding() ? h("button", { class: "btn link", onclick: () => removeRow(data.summaries, row), "aria-label": `Remove summary for ${row.organization || "organization"}` }, "Remove") : null))))
      : h("p", { class: "muted funding-empty" }, "Add a meeting brief, contact update, or opportunity note."));
  data.fundingPathways ??= [];
  const pathwayStages = ["Opportunity identified", "Concept note prepared", "Partner discussion", "Application drafting", "Submitted", "On hold"];
  const fundingPathwaysCard = h("section", { class: "card flush funding-wide pathways-card" },
    h("div", { class: "card-head" }, h("div", {}, h("h2", {}, "Funding pathways & tier readiness"), h("p", { class: "funding-hint" }, "Track the kind of support, the evidence TMA can offer, and what each route still needs. Amounts stay unset until a call or co-design gives us a real figure.")),
      canEditFunding() ? h("button", { class: "btn secondary small", onclick: () => openFundingForm("Add funding pathway", [
        { key: "tier", label: "Pathway / tier", required: true, focus: true }, { key: "opportunity", label: "Opportunity or partner", required: true },
        { key: "contactEmail", label: "Contact email(s)", placeholder: "Separate multiple emails with semicolons" },
        { key: "amountBand", label: "Amount or budget status", value: "To be confirmed" }, { key: "stage", label: "Stage", type: "select", value: pathwayStages[0], options: pathwayStages.map((value) => ({ value, label: value })) },
        { key: "tmaReadiness", label: "TMA fit and evidence", multiline: true }, { key: "gapsNextStep", label: "Gaps and next step", multiline: true },
        { key: "links", label: "Reference links", multiline: true, placeholder: "One per line: Link title | https://..." },
      ], addFundingPathway) }, "Add pathway") : null),
    data.fundingPathways.length ? fundingTable(["Pathway / tier", "Opportunity or partner", "Contact email", "Amount / budget", "Stage", "TMA fit and evidence", "Gaps and next step", "Links", ""], data.fundingPathways.map((row) => h("tr", {},
      h("td", {}, edit(row, "tier", "Pathway or tier")), h("td", {}, edit(row, "opportunity", "Opportunity or partner", { multiline: true })),
      h("td", {}, contactEmails(row, "contactEmail", "Contact email(s)")),
      h("td", {}, edit(row, "amountBand", "Amount or budget status", { multiline: true })),
      h("td", {}, edit(row, "stage", "Pathway stage", { type: "select", options: pathwayStages.map((value) => ({ value, label: value })) })),
      h("td", {}, edit(row, "tmaReadiness", "TMA fit and evidence", { multiline: true, emptyLabel: "Add fit and evidence" })),
      h("td", {}, edit(row, "gapsNextStep", "Gaps and next step", { multiline: true, emptyLabel: "Add gaps and next step" })),
      h("td", {}, sourceLinks(row, "links", "Reference links")),
      h("td", {}, canEditFunding() ? h("button", { class: "btn link", onclick: () => removeRow(data.fundingPathways, row), "aria-label": `Remove ${row.tier || "funding pathway"}` }, "Remove") : null))))
      : h("p", { class: "muted funding-empty" }, "Add a funding pathway to compare grant calls, pilot partnerships, and programme support."));
  const fileInput = h("input", { type: "file", accept: "application/json,.json", class: "funding-file-input", "aria-label": "Import tracker JSON", onchange: (e) => e.target.files?.[0] && importData(e.target.files[0]) });
  const sections = [
    { key: "overview", label: "Overview", content: [statusCard, readinessCard] },
    { key: "funders", label: "Funders", content: [fundersCard] },
    { key: "applications", label: "Applications", content: [applicationsCard] },
    { key: "followups", label: "Follow-ups", content: [followUpsCard] },
    { key: "summaries", label: "Summaries", content: [summariesCard] },
    { key: "grant-readiness", label: "Grant readiness", content: [fundingPathwaysCard] },
    { key: "programmes", label: "Programmes", content: [programmesCard] },
    { key: "charts", label: "Charts", content: [h("div", { class: "funding-chart-grid" }, statusChart, readinessChart)] },
  ];
  const requestedSection = new URLSearchParams(location.hash.split("?")[1] ?? "").get("section");
  const initialSectionIndex = Math.max(0, sections.findIndex((section) => section.key === requestedSection));
  const panels = sections.map((section, index) => h("div", { class: `funding-panel${section.key === "overview" ? " funding-overview" : ""}`, hidden: index !== initialSectionIndex }, ...section.content));
  const sectionTabs = h("nav", { class: "funding-tabs", "aria-label": "Funding sections" }, ...sections.map((section, index) => {
    const button = h("button", { type: "button", class: `funding-tab${index === initialSectionIndex ? " active" : ""}`, "aria-pressed": index === initialSectionIndex, onclick: () => {
      const nextHash = section.key === "overview" ? "#/funding" : `#/funding?section=${encodeURIComponent(section.key)}`;
      history.replaceState(history.state, "", nextHash);
      panels.forEach((panel, panelIndex) => { panel.hidden = panelIndex !== index; });
      sectionTabs.querySelectorAll(".funding-tab").forEach((tab, tabIndex) => { tab.classList.toggle("active", tabIndex === index); tab.setAttribute("aria-pressed", String(tabIndex === index)); });
    } }, section.label);
    return button;
  }));
  const sectionPanels = h("div", { class: "funding-panels" }, ...panels);
  const dataTools = isAdmin() ? h("details", { class: "funding-tools" },
    h("summary", {}, "Data tools"),
    h("div", { class: "funding-tools-menu" },
      h("label", { class: "btn secondary funding-import" }, "Import data", fileInput),
      h("button", { class: "btn secondary", onclick: exportData }, "Export data"),
      h("button", { class: "btn link", onclick: resetTracker }, "Reset tracker"))) : null;
  return [
    pageHead("Funding", editCopy("title", "Dashboard title"), isAdmin() ? h("button", { class: "btn accent", onclick: saveSnapshot, disabled: saved }, saved ? "Saved" : "Save current data") : null, dataTools),
    h("p", { class: "funding-updated-note" }, editCopy("updatedNote", "Dashboard update note", { multiline: true })),
    updatedAt ? h("p", { class: "muted small" }, `Last saved ${new Date(updatedAt).toLocaleString("en-GB")}`) : null,
    h("div", { class: "funding-stats" }, ...data.metrics.map(metricCard)),
    sectionTabs,
    sectionPanels,
  ];
}

function shell(content) {
  const current = location.hash.split("?")[0].replace(/\/\d+$/, "") || "#/overview";
  return h("div", { class: "shell" },
    h("aside", { class: "sidebar" },
      h("div", { class: "brand" },
        h("img", { class: "brand-mark", src: "/admin/brand.svg", alt: "" }),
        h("div", { class: "brand-name" }, "Traverse", h("span", {}, "Minds"), h("small", {}, "Admin"))),
      h("nav", { class: "nav", "aria-label": "Admin" },
        NAV.filter((n) => !n.admin || isAdmin()).map((n) =>
          h("a", { href: n.hash === "#/leads" ? state.lastLeadsHash : n.hash, class: current === n.hash ? "active" : null, "aria-current": current === n.hash ? "page" : null },
            n.label, n.badge && state.newCount ? h("span", { class: "count", title: "New leads" }, state.newCount) : null))),
      h("div", { class: "sidebar-foot" }, h("strong", {}, state.user.name), state.user.role)),
    h("main", { class: "main" }, content));
}

const pageHead = (eyebrow, title, ...right) =>
  h("div", { class: "page-head" }, h("div", {}, h("p", { class: "eyebrow" }, eyebrow), h("h1", {}, title)), h("div", { class: "actions" }, ...right));

function pager(page, pages, go) {
  if (pages <= 1) return null;
  return h("div", { class: "pager" },
    h("button", { class: "btn secondary", disabled: page <= 1, onclick: () => go(page - 1) }, "← Previous"),
    h("span", { class: "muted" }, `Page ${page} of ${pages}`),
    h("button", { class: "btn secondary", disabled: page >= pages, onclick: () => go(page + 1) }, "Next →"));
}

// ── overview ─────────────────────────────────────────────────────────────
function dailyChart(daily) {
  // Draw at roughly the on-screen width so axis text keeps its real size on phones
  const W = Math.max(280, Math.min(640, window.innerWidth - 96)), H = 200, P = { t: 12, r: 8, b: 24, l: 28 };
  const max = Math.max(1, ...daily.map((d) => d.count));
  const step = max <= 5 ? 1 : Math.ceil(max / 4);
  const top = Math.ceil(max / step) * step;
  const bw = (W - P.l - P.r) / daily.length;
  const y = (v) => P.t + (1 - v / top) * (H - P.t - P.b);
  const root = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Leads per day, last 30 days" });
  for (let v = 0; v <= top; v += step) {
    root.append(svg("line", { class: "grid-line", x1: P.l, x2: W - P.r, y1: y(v), y2: y(v) }));
    root.append(svg("text", { class: "axis", x: P.l - 6, y: y(v) + 3, "text-anchor": "end" }, v));
  }
  let lastLabelX = -Infinity;
  daily.forEach((d, i) => {
    const x = P.l + i * bw;
    const bar = svg("rect", { class: "bar", x: x + 1, y: y(d.count), width: Math.max(bw - 2, 1), height: Math.max(y(0) - y(d.count), d.count ? 1 : 0) });
    bar.append(svg("title", {}, `${fmtDate(d.day, false)}: ${plural(d.count, "lead")}`));
    // Click a day to see its leads
    bar.addEventListener("click", () => (location.hash = `#/leads?from=${d.day}&to=${d.day}`));
    root.append(bar);
    const labelX = x + bw / 2;
    // A label every week plus today, skipping any that would collide with the previous one
    if ((i % 7 === 0 || i === daily.length - 1) && labelX - lastLabelX > 44) {
      lastLabelX = labelX;
      root.append(svg("text", { class: "axis", x: labelX, y: H - 6, "text-anchor": "middle" },
        new Date(d.day).toLocaleDateString("en-GB", { day: "numeric", month: "short" })));
    }
  });
  return h("div", { class: "chart" }, root);
}

/** Horizontal bars, one per status, linking to the filtered lead list. */
function pipeline(byStatus) {
  const counts = Object.fromEntries(byStatus.map((s) => [s.status, s.count]));
  const max = Math.max(1, ...byStatus.map((s) => s.count));
  return h("ul", { class: "pipeline" }, state.meta.statuses.map((s) => {
    const fill = h("span", { class: `fill ${s}` });
    fill.style.width = `${((counts[s] ?? 0) / max) * 100}%`;
    return h("li", {}, h("a", { href: `#/leads?status=${s}` },
      h("span", { class: "label" }, s),
      h("span", { class: "track" }, fill),
      h("span", { class: "num" }, counts[s] ?? 0)));
  }));
}

function trend(now, before) {
  if (!before && !now) return null;
  if (!before) return h("span", { class: "trend up" }, "new this week");
  const pct = Math.round(((now - before) / before) * 100);
  if (pct === 0) return h("span", { class: "trend" }, "same as the week before");
  return h("span", { class: `trend ${pct > 0 ? "up" : "down"}` }, `${pct > 0 ? "▲" : "▼"} ${Math.abs(pct)}% vs the week before`);
}

async function renderOverview() {
  const s = await api("/stats");
  state.newCount = s.byStatus.find((b) => b.status === "new")?.count ?? 0;
  const t = s.totals;
  const closed = t.won + t.lost;
  const stat = (value, label, sub, accent) =>
    h("div", { class: `card stat${accent ? " accent" : ""}` }, h("div", { class: "value" }, value), h("div", { class: "label" }, label), sub ? h("div", { class: "sub" }, sub) : null);

  return [
    pageHead("Dashboard", "Overview", h("a", { class: "btn secondary", href: "#/leads?status=new&sort=oldest" }, "Work the queue")),
    t.stale
      ? h("a", { class: "notice warn", href: "#/leads?status=new&sort=oldest" },
          h("strong", {}, `${plural(t.stale, "lead")} waiting more than 48 hours.`), " Oldest first →")
      : null,
    h("div", { class: "grid grid-4" },
      stat(t.new, "New, not yet contacted", t.stale ? `${t.stale} older than 48 h` : "Nothing overdue", true),
      stat(t.last7, "Leads in the last 7 days", trend(t.last7, t.prev7)),
      stat(closed ? `${Math.round((t.won / closed) * 100)}%` : "—", "Win rate", closed ? `${t.won} won of ${closed} closed` : "No leads closed yet"),
      stat(fmtHours(s.response.median_hours), "Median first response",
        s.response.sample ? `Across ${plural(s.response.sample, "lead")}, last 30 days` : "No responses logged yet")),
    h("div", { class: "grid grid-2" },
      h("div", { class: "card" }, h("h2", {}, "Leads per day"), h("p", { class: "muted small" }, `Last 30 days, excluding spam · ${t.last30} total · click a bar to open that day`), dailyChart(s.daily)),
      h("div", { class: "card" }, h("h2", {}, "Pipeline"), h("p", { class: "muted small" }, "All time"), pipeline(s.byStatus))),
    h("div", { class: "grid grid-2" },
      h("div", { class: "card flush" },
        h("div", { class: "card-head" }, h("h2", {}, "Latest leads"), h("a", { class: "muted small", href: "#/leads" }, "View all →")),
        leadTable(s.recent)),
      h("div", { class: "card flush" },
        h("div", { class: "card-head" }, h("h2", {}, "By form")),
        s.byForm.length
          ? h("table", {},
              h("thead", {}, h("tr", {}, h("th", {}, "Form"), h("th", { class: "num" }, "New"), h("th", { class: "num" }, "30 days"), h("th", { class: "num" }, "Total"))),
              h("tbody", {}, s.byForm.map((f) => h("tr", { class: "link", onclick: () => (location.hash = `#/leads?form=${encodeURIComponent(f.form)}`) },
                h("td", {}, formLabel(f.form)), h("td", { class: "num" }, f.new || h("span", { class: "muted" }, "0")), h("td", { class: "num" }, f.last30), h("td", { class: "num" }, f.total)))))
          : h("p", { class: "empty" }, "No leads yet."))),
  ];
}

/**
 * Lead rows. With `selection` (a Set of ids) each row gets a checkbox; `onSelect` is called after it changes.
 * Rows are real links, so open-in-new-tab and keyboard navigation work.
 */
function leadTable(rows, { selection, onSelect } = {}) {
  if (!rows.length) return h("p", { class: "empty" }, "No leads match.");
  const selectable = Boolean(selection);
  const boxes = [];
  const all = selectable ? h("input", { type: "checkbox", "aria-label": "Select all on this page" }) : null;
  const syncAll = () => {
    if (!all) return;
    const n = rows.filter((r) => selection.has(r.id)).length;
    all.checked = n === rows.length;
    all.indeterminate = n > 0 && n < rows.length;
  };
  all?.addEventListener("change", () => {
    for (const r of rows) all.checked ? selection.add(r.id) : selection.delete(r.id);
    boxes.forEach((b) => (b.checked = all.checked));
    onSelect?.();
  });

  const table = h("div", { class: "table-wrap" }, h("table", {},
    h("thead", {}, h("tr", {}, selectable ? h("th", { class: "check" }, all) : null,
      h("th", {}, "Received"), h("th", {}, "Form"), h("th", {}, "Name"), h("th", { class: "email" }, "Email"), h("th", {}, "Status"))),
    h("tbody", {}, rows.map((r) => {
      const href = `#/leads/${r.id}`;
      let box = null;
      if (selectable) {
        box = h("input", { type: "checkbox", "aria-label": `Select ${r.name ?? r.email ?? `lead ${r.id}`}` });
        box.checked = selection.has(r.id);
        box.addEventListener("change", () => {
          box.checked ? selection.add(r.id) : selection.delete(r.id);
          syncAll();
          onSelect?.();
        });
        boxes.push(box);
      }
      return h("tr", { class: `link${r.status === "new" ? " unread" : ""}`, onclick: (e) => {
          if (e.target.closest("a, input, label")) return;
          location.hash = href;
        } },
        selectable ? h("td", { class: "check" }, h("label", {}, box)) : null,
        h("td", { class: "nowrap", title: fmtDate(r.created_at) }, ago(r.created_at)),
        h("td", {}, h("span", { class: "tag" }, formLabel(r.form))),
        h("td", {}, h("a", { href, class: "row-link" }, r.name ?? "—"), r.has_notes ? h("span", { class: "muted small", title: "Has notes" }, "  ✎") : null),
        h("td", { class: "email" }, r.email ?? "—"),
        h("td", {}, chip(r.status)));
    }))));
  syncAll();
  return table;
}

// ── leads list ───────────────────────────────────────────────────────────
async function renderLeads(params) {
  const page = Number(params.get("page")) || 1;
  const data = await api(`/submissions?${params}`);
  state.lastLeadsHash = location.hash;

  const set = (k, v) => {
    const p = new URLSearchParams(params);
    v ? p.set(k, v) : p.delete(k);
    if (k !== "page") p.delete("page");
    location.hash = `#/leads?${p}`;
  };
  const search = h("input", { type: "search", id: "lead-search", placeholder: "Search name, email, message, notes…", title: "Press / to search from anywhere", value: params.get("q") ?? "", "aria-label": "Search leads" });
  // A form so the phone keyboard's Go/Search key submits too
  const searchForm = h("form", { class: "search", role: "search", onsubmit: (e) => (e.preventDefault(), set("q", search.value.trim())) }, search);

  const exportParams = new URLSearchParams(params);
  exportParams.delete("page");
  const pages = Math.max(1, Math.ceil(data.count / data.pageSize));

  // Bulk actions on the selected rows
  const selection = new Set();
  const bulkLabel = h("strong", {});
  const bulk = h("div", { class: "bulk", hidden: true },
    bulkLabel,
    h("span", { class: "muted" }, "Mark as"),
    state.meta.statuses.map((s) => h("button", { class: "btn secondary", onclick: () => bulkSet(s) }, s)),
    h("button", { class: "btn link", onclick: () => route() }, "Clear selection"));
  const onSelect = () => {
    bulk.hidden = selection.size === 0;
    bulkLabel.textContent = `${plural(selection.size, "lead")} selected`;
  };
  async function bulkSet(status) {
    if (status === "spam" && !confirm(`Mark ${plural(selection.size, "lead")} as spam? They will be hidden from the overview.`)) return;
    bulk.querySelectorAll("button").forEach((b) => (b.disabled = true));
    try {
      const { updated } = await api("/submissions", { method: "PATCH", body: { ids: [...selection], status } });
      toast(`${plural(updated, "lead")} marked ${status}.`);
      await route();
    } catch (err) {
      if (err.message === "unauthenticated") return;
      toast(err.message, "error");
      bulk.querySelectorAll("button").forEach((b) => (b.disabled = false));
    }
  }

  const filtered = [...params.keys()].some((k) => k !== "page");
  return [
    pageHead("Leads", plural(data.count, "lead"),
      isAdmin() ? h("a", { class: "btn secondary", href: `/admin/api/export.csv?${exportParams}`, download: true }, "Export CSV") : null),
    h("div", { class: "filters" },
      searchForm,
      h("select", { "aria-label": "Form", onchange: (e) => set("form", e.target.value) },
        h("option", { value: "" }, "All forms"),
        data.forms.map((f) => h("option", { value: f, selected: params.get("form") === f }, formLabel(f)))),
      h("select", { "aria-label": "Status", onchange: (e) => set("status", e.target.value) },
        h("option", { value: "" }, "All statuses"),
        state.meta.statuses.map((s) => h("option", { value: s, selected: params.get("status") === s }, s))),
      h("input", { type: "date", "aria-label": "From", title: "From", value: params.get("from") ?? "", onchange: (e) => set("from", e.target.value) }),
      h("input", { type: "date", "aria-label": "To", title: "To", value: params.get("to") ?? "", onchange: (e) => set("to", e.target.value) }),
      h("select", { "aria-label": "Sort", onchange: (e) => set("sort", e.target.value) },
        h("option", { value: "" }, "Newest first"),
        h("option", { value: "oldest", selected: params.get("sort") === "oldest" }, "Oldest first")),
      filtered ? h("a", { class: "btn link", href: "#/leads" }, "Clear filters") : null),
    bulk,
    leadTable(data.rows, { selection, onSelect }),
    pager(page, pages, (p) => set("page", String(p))),
  ];
}

// ── lead detail ──────────────────────────────────────────────────────────
const humanKey = (k) => k.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[-_]/g, " ");
const valueText = (v) =>
  v == null || v === "" ? "—"
  : Array.isArray(v) ? v.join(", ")
  : typeof v === "object" ? (v.file ? `${v.file} (${Math.round(v.size / 1024)} KB, attached to the notification email)` : JSON.stringify(v, null, 2))
  : String(v);

function describeHistory(e) {
  const d = e.detail ?? {};
  const parts = [];
  if (e.action === "update_submission") {
    if (d.status) parts.push(`changed status ${d.status.join(" → ")}`);
    if (d.notes) parts.push("edited notes");
    return (parts.join(", ") || "updated") + (d.bulk ? " (bulk)" : "");
  }
  return e.action.replace(/_/g, " ");
}

async function renderLead(id) {
  const lead = await api(`/submissions/${id}`);
  let loadedAt = lead.updated_at;
  const msg = h("p", { class: "error", role: "status" });

  const status = h("select", { "aria-label": "Status" }, state.meta.statuses.map((s) => h("option", { value: s, selected: lead.status === s }, s)));
  const notes = h("textarea", { placeholder: "Internal notes: calls, quotes sent, next steps…  (Ctrl+Enter saves)", "aria-label": "Notes" });
  notes.value = lead.notes ?? "";
  const dirty = () => status.value !== lead.status || notes.value !== (lead.notes ?? "");

  async function save(nextStatus) {
    if (nextStatus) status.value = nextStatus;
    if (!dirty()) return toast("Nothing to save.");
    saveBtn.disabled = true;
    msg.textContent = "";
    try {
      await api(`/submissions/${id}`, { method: "PATCH", body: { status: status.value, notes: notes.value, expectedUpdatedAt: loadedAt } });
      toast(status.value !== lead.status ? `Marked ${status.value}.` : "Notes saved.");
      await route();
    } catch (err) {
      if (err.message === "unauthenticated") return;
      msg.replaceChildren(err.message, err.status === 409 ? h("button", { class: "btn link", onclick: () => route() }, " Reload") : "");
      saveBtn.disabled = false;
    }
  }
  const saveBtn = h("button", { class: "btn accent", onclick: () => save() }, "Save changes");
  notes.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) save();
  });

  const phone = lead.data?.phone ? String(lead.data.phone).replace(/[^\d+]/g, "") : null;
  // Local Ugandan numbers (07…) need the country code for WhatsApp
  const waPhone = phone ? (phone.startsWith("0") ? `256${phone.slice(1)}` : phone.replace(/^\+/, "")) : null;
  const firstName = (lead.name ?? "").split(" ")[0];

  const del = isAdmin() ? h("button", {
    class: "btn danger",
    onclick: async () => {
      const typed = prompt(`This permanently deletes this person's data (e.g. for a data-protection request).\nType DELETE to confirm.`);
      if (typed !== "DELETE") return;
      try {
        await api(`/submissions/${id}`, { method: "DELETE" });
        toast("Lead deleted.");
        location.hash = state.lastLeadsHash;
      } catch (err) {
        msg.textContent = err.message;
      }
    },
  }, "Delete data") : null;

  const copy = (value, label) => h("button", { class: "btn link small", title: `Copy ${label}`, onclick: async () => {
    try {
      await navigator.clipboard.writeText(value);
      toast(`${label} copied.`);
    } catch {
      toast("Could not copy.", "error");
    }
  } }, "Copy");

  // Quick one-click moves for the usual next step
  const next = { new: ["contacted", "spam"], contacted: ["won", "lost"], won: [], lost: ["contacted"], spam: ["new"] }[lead.status] ?? [];

  const fields = Object.entries(lead.data ?? {});
  return [
    h("p", {}, h("a", { href: state.lastLeadsHash, class: "muted small" }, "← Back to leads")),
    pageHead(formLabel(lead.form), lead.name ?? lead.email ?? `Lead #${lead.id}`, chip(lead.status)),
    h("div", { class: "detail" },
      h("div", { class: "grid" },
        h("div", { class: "card" },
          h("h2", {}, "Submission"),
          h("p", { class: "muted small" }, `Received ${fmtDate(lead.created_at)} (${ago(lead.created_at)})${lead.country ? ` · from ${lead.country}` : ""} · #${lead.id}`),
          h("dl", { class: "fields" }, fields.flatMap(([k, v]) => [h("dt", {}, humanKey(k)), h("dd", {}, valueText(v))]))),
        lead.related.length
          ? h("div", { class: "card flush" },
              h("div", { class: "card-head" }, h("h2", {}, `Other submissions from this person (${lead.related.length})`)),
              h("table", {}, h("tbody", {}, lead.related.map((r) => h("tr", { class: "link", onclick: () => (location.hash = `#/leads/${r.id}`) },
                h("td", { class: "nowrap" }, fmtDate(r.created_at, false)),
                h("td", {}, h("a", { href: `#/leads/${r.id}`, class: "row-link" }, formLabel(r.form))),
                h("td", {}, chip(r.status)))))))
          : null),
      h("div", { class: "grid" },
        h("div", { class: "card" },
          h("h2", {}, "Follow up"),
          h("dl", { class: "contact" },
            lead.email ? [h("dt", {}, "Email"), h("dd", {}, h("a", { href: `mailto:${lead.email}` }, lead.email), copy(lead.email, "Email"))] : null,
            phone ? [h("dt", {}, "Phone"), h("dd", {}, h("a", { href: `tel:${phone}` }, lead.data.phone), copy(phone, "Phone"))] : null),
          h("div", { class: "actions" },
            lead.email ? h("a", { class: "btn", href: `mailto:${lead.email}?subject=${encodeURIComponent(`Re: your ${formLabel(lead.form).toLowerCase()} — Traverse Minds Africa`)}&body=${encodeURIComponent(`Hi ${firstName},\n\n`)}` }, "Reply by email") : null,
            waPhone ? h("a", { class: "btn secondary", href: `https://wa.me/${waPhone}?text=${encodeURIComponent(`Hi ${firstName}, this is Traverse Minds Africa following up on your ${formLabel(lead.form).toLowerCase()}.`)}`, target: "_blank", rel: "noopener noreferrer" }, "WhatsApp") : null),
          next.length ? h("div", { class: "quick" }, h("span", { class: "muted small" }, "Quick:"),
            next.map((s) => h("button", { class: "btn secondary", onclick: () => save(s) }, `Mark ${s}`))) : null),
        h("div", { class: "card" },
          h("h2", {}, "Status & notes"),
          h("div", { class: "grid" }, h("label", { class: "field" }, "Status", status), h("label", { class: "field" }, "Notes", notes)),
          h("div", { class: "actions spaced" }, saveBtn, del),
          msg,
          lead.updated_at !== lead.created_at ? h("p", { class: "muted small" }, `Last updated ${ago(lead.updated_at)}`) : null),
        h("div", { class: "card" },
          h("h2", {}, "History"),
          lead.history.length
            ? h("ul", { class: "history" }, lead.history.map((e) => h("li", {},
                h("strong", {}, e.user_name ?? "System"), ` ${describeHistory(e)}`,
                h("div", { class: "muted", title: fmtDate(e.created_at) }, ago(e.created_at)))))
            : h("p", { class: "muted small" }, "No changes yet."))),
    ),
  ];
}

// ── users ────────────────────────────────────────────────────────────────
async function renderUsers() {
  const users = await api("/users");
  const msg = h("p", { class: "error", role: "status" });
  const form = h("form", {
    class: "form-grid",
    onsubmit: async (e) => {
      e.preventDefault();
      const fd = Object.fromEntries(new FormData(form));
      try {
        await api("/users", { method: "POST", body: fd });
        toast(`Added ${fd.name}. Share the temporary password with them privately.`);
        route();
      } catch (err) {
        msg.textContent = err.message;
      }
    },
  },
    h("label", { class: "field" }, "Name", h("input", { type: "text", name: "name", required: true })),
    h("label", { class: "field" }, "Email", h("input", { type: "email", name: "email", required: true })),
    h("label", { class: "field" }, "Role", h("select", { name: "role" }, state.meta.roles.map((r) => h("option", { value: r, selected: r === "viewer" }, r)))),
    h("label", { class: "field" }, "Temporary password (12+ chars)", h("input", { type: "password", name: "password", required: true, minlength: "12", autocomplete: "new-password" })),
    h("button", { class: "btn accent", type: "submit" }, "Add user"));

  const update = async (id, body, done) => {
    try {
      await api(`/users/${id}`, { method: "PATCH", body });
      toast(done);
      route();
    } catch (err) {
      msg.textContent = err.message;
    }
  };

  return [
    pageHead("Team", "Users"),
    h("div", { class: "table-wrap" }, h("table", {},
      h("thead", {}, h("tr", {}, h("th", {}, "Name"), h("th", {}, "Email"), h("th", {}, "Role"), h("th", {}, "Last sign-in"), h("th", {}, ""))),
      h("tbody", {}, users.map((u) => h("tr", { class: u.active ? null : "inactive" },
        h("td", {}, u.name, u.id === state.user.id ? h("span", { class: "muted small" }, "  (you)") : null, u.active ? null : h("span", { class: "muted small" }, "  (deactivated)")),
        h("td", {}, u.email),
        h("td", {}, h("select", { "aria-label": `Role for ${u.name}`, disabled: u.id === state.user.id, onchange: (e) => update(u.id, { role: e.target.value }, `${u.name} is now ${e.target.value}.`) },
          state.meta.roles.map((r) => h("option", { value: r, selected: u.role === r }, r)))),
        h("td", { class: "nowrap", title: u.last_login_at ? fmtDate(u.last_login_at) : null }, u.last_login_at ? ago(u.last_login_at) : "Never"),
        h("td", { class: "actions" },
          h("button", { class: "btn secondary", onclick: () => {
            const pw = prompt(`New temporary password for ${u.name} (12+ characters).\nThey will be signed out everywhere.`);
            if (pw) update(u.id, { password: pw }, `Password reset for ${u.name}.`);
          } }, "Reset password"),
          u.id === state.user.id ? null : h("button", { class: u.active ? "btn danger" : "btn secondary", onclick: () => {
            if (u.active && !confirm(`Deactivate ${u.name}? They will be signed out immediately.`)) return;
            update(u.id, { active: !u.active }, `${u.name} ${u.active ? "deactivated" : "reactivated"}.`);
          } }, u.active ? "Deactivate" : "Reactivate"))))))),
    msg,
    h("div", { class: "card" }, h("h2", {}, "Add a team member"), h("p", { class: "muted small" }, "Viewers can update leads and the funding tracker. Admins can also export tracker data, reset the tracker, delete lead data, manage users and read the audit log."), form),
  ];
}

// ── audit ────────────────────────────────────────────────────────────────
function describeAudit(r) {
  const d = r.detail ?? {};
  switch (r.action) {
    case "login": return d.ip ? `from ${d.ip}` : "";
    case "update_submission": return [d.status && `status ${d.status.join(" → ")}`, d.notes && "notes edited", d.bulk && "bulk"].filter(Boolean).join(", ");
    case "delete_submission": return d.form ? `${formLabel(d.form)} submission erased` : "";
    case "export": return `${plural(d.rows ?? 0, "row")}${d.query ? `, filter ${decodeURIComponent(d.query.replace(/^\?/, "").replace(/\+/g, " ")) || "none"}` : ""}`;
    case "create_user": return `${d.email} as ${d.role}`;
    case "update_user": return [r.target_name ?? `user #${d.userId}`, d.role && `role → ${d.role}`, d.active === true && "reactivated", d.active === false && "deactivated", d.passwordReset && "password reset"].filter(Boolean).join(", ");
    case "update_funding_tracker": return d.fields?.length ? `edited ${d.fields.join(", ")}` : "funding dashboard saved";
    case "reset_funding_tracker": return "reset tracker to initial values";
    default: return Object.keys(d).length ? JSON.stringify(d) : "";
  }
}

async function renderAudit(params) {
  const page = Number(params.get("page")) || 1;
  const data = await api(`/audit?${params}`);
  const set = (k, v) => {
    const p = new URLSearchParams(params);
    v ? p.set(k, v) : p.delete(k);
    if (k !== "page") p.delete("page");
    location.hash = `#/audit?${p}`;
  };
  return [
    pageHead("Accountability", "Audit log"),
    h("div", { class: "filters" },
      h("select", { "aria-label": "Action", onchange: (e) => set("action", e.target.value) },
        h("option", { value: "" }, "All actions"),
        data.actions.map((a) => h("option", { value: a, selected: params.get("action") === a }, a.replace(/_/g, " ")))),
      h("span", { class: "muted" }, `${data.count} ${data.count === 1 ? "entry" : "entries"}`)),
    data.rows.length
      ? h("div", { class: "table-wrap" }, h("table", {},
          h("thead", {}, h("tr", {}, h("th", {}, "When"), h("th", {}, "Who"), h("th", {}, "Action"), h("th", {}, "Lead"), h("th", {}, "Detail"))),
          h("tbody", {}, data.rows.map((r) => h("tr", {},
            h("td", { class: "nowrap", title: ago(r.created_at) }, fmtDate(r.created_at)),
            h("td", {}, r.user_name ?? "—"),
            h("td", {}, r.action.replace(/_/g, " ")),
            h("td", {}, r.submission_id && r.action !== "delete_submission" ? h("a", { href: `#/leads/${r.submission_id}` }, `#${r.submission_id}`) : r.submission_id ? `#${r.submission_id}` : "—"),
            h("td", { class: "muted small" }, describeAudit(r)))))))
      : h("p", { class: "empty" }, "No entries."),
    pager(page, Math.max(1, Math.ceil(data.count / data.pageSize)), (p) => set("page", String(p))),
  ];
}

// ── account ──────────────────────────────────────────────────────────────
async function renderAccount() {
  const msg = h("p", { class: "error", role: "status" });
  const form = h("form", {
    class: "grid",
    onsubmit: async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      if (fd.get("next") !== fd.get("repeat")) return (msg.textContent = "New passwords do not match.");
      try {
        await api("/password", { method: "POST", body: { current: fd.get("current"), next: fd.get("next") } });
        form.reset();
        msg.textContent = "";
        toast("Password changed.");
      } catch (err) {
        msg.textContent = err.message;
      }
    },
  },
    h("label", { class: "field" }, "Current password", h("input", { type: "password", name: "current", required: true, autocomplete: "current-password" })),
    h("label", { class: "field" }, "New password (12+ characters)", h("input", { type: "password", name: "next", required: true, minlength: "12", autocomplete: "new-password" })),
    h("label", { class: "field" }, "Repeat new password", h("input", { type: "password", name: "repeat", required: true, autocomplete: "new-password" })),
    h("div", { class: "actions" }, h("button", { class: "btn accent", type: "submit" }, "Change password")),
    msg);

  return [
    pageHead("Account", state.user.name),
    h("div", { class: "grid grid-2" },
      h("div", { class: "card" }, h("h2", {}, "Change password"), form),
      h("div", { class: "card" },
        h("h2", {}, "Signed in as"),
        h("p", {}, state.user.email, h("br"), h("span", { class: "muted" }, `Role: ${state.user.role}`)),
        h("button", { class: "btn secondary", onclick: async () => {
          await api("/logout", { method: "POST" });
          state.user = null;
          renderLogin("Signed out.");
        } }, "Sign out"))),
  ];
}

// ── router ───────────────────────────────────────────────────────────────
let routeSeq = 0;
async function route() {
  if (!state.user) return;
  const seq = ++routeSeq;
  const [path, query = ""] = location.hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  document.body.classList.add("loading");
  try {
    let render;
    const lead = path.match(/^\/leads\/(\d+)$/);
    if (lead) render = () => renderLead(lead[1]);
    else if (path === "/leads") render = () => renderLeads(params);
    else if (path === "/funding") render = renderFunding;
    else if (path === "/users" && isAdmin()) render = renderUsers;
    else if (path === "/audit" && isAdmin()) render = () => renderAudit(params);
    else if (path === "/account") render = renderAccount;
    else render = renderOverview;
    const [content] = await Promise.all([render(), render === renderOverview ? null : loadBadge()]);
    // A slower, older navigation must not overwrite a newer one
    if (seq !== routeSeq) return;
    const scroll = window.scrollY;
    const samePage = app.dataset.hash === location.hash;
    app.replaceChildren(shell(content));
    app.dataset.hash = location.hash;
    window.scrollTo(0, samePage ? scroll : 0);
    document.title = `${app.querySelector("h1")?.textContent ?? "Admin"} · Traverse Minds Admin`;
  } catch (err) {
    if (seq !== routeSeq || err.message === "unauthenticated") return;
    app.replaceChildren(h("div", { class: "login" }, h("div", { class: "card" }, h("h1", {}, "Something went wrong"), h("p", { class: "error" }, err.message), h("a", { class: "btn", href: "#/overview" }, "Back to overview"))));
  } finally {
    if (seq === routeSeq) document.body.classList.remove("loading");
  }
}

async function boot() {
  const localPreview = ["localhost", "127.0.0.1"].includes(location.hostname) && new URLSearchParams(location.search).get("preview") === "1";
  if (localPreview) {
    state.user = { name: "Local preview", role: "admin" };
    state.meta = { statuses: [], roles: [] };
    if (!location.hash) location.hash = "#/funding";
    await route();
    return;
  }
  try {
    state.user ??= await api("/me");
    state.meta = await api("/meta");
    if (!location.hash) location.hash = "#/overview";
    await route();
  } catch (err) {
    if (err.message !== "unauthenticated") renderLogin();
  }
}

// "/" jumps to the lead search, like most web apps
document.addEventListener("keydown", (e) => {
  if (e.key !== "/" || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.target.closest?.("input, textarea, select, [contenteditable]")) return;
  const search = document.getElementById("lead-search");
  if (!state.user) return;
  e.preventDefault();
  if (search) search.focus();
  else location.hash = "#/leads";
});

// Refresh the new-lead badge when staff come back to the tab
document.addEventListener("visibilitychange", async () => {
  if (document.visibilityState !== "visible" || !state.user) return;
  await loadBadge();
  // Patch the badge in place: re-rendering would throw away notes someone is halfway through typing
  const link = app.querySelector('.nav a[href^="#/leads"]');
  if (!link) return;
  let badge = link.querySelector(".count");
  if (!state.newCount) return badge?.remove();
  if (!badge) link.append((badge = h("span", { class: "count", title: "New leads" })));
  badge.textContent = state.newCount;
});

window.addEventListener("hashchange", route);
boot();
