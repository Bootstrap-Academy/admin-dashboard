// Built dashboard with intercepted APIs and two native loopback denial streams; no DB.
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { join } from "node:path";
import crypto from "node:crypto";
import { browserContext, connectToBrowser } from "./browser-context.mjs";
const { app, api, run, downloadPath, target, setApiHandler, report } = browserContext();
const records = [],
  errors = [],
  escaped = [],
  groups = [],
  panels = [],
  direct = [],
  expectedDirect = [];
let directNext = 0,
  holdLose = false,
  holdDeny = false,
  holdRecreated = false;
const holdPosts = [],
  determinationPosts = [],
  responses = [];
let determinationLose = false,
  determinationHistory = false,
  determinationDeny = false,
  determinationOriginal = null;
let browser,
  held = null,
  holdNext = "",
  ready;
const result = {
  run,
  records,
  direct,
  errors,
  escaped,
  groups,
  panels,
  responses,
};
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function tree(path, prefix = "") {
  const map = {};
  for (const entry of (await fs.readdir(path, { withFileTypes: true })).sort(
    (a, b) => a.name.localeCompare(b.name),
  )) {
    const name = prefix + entry.name,
      file = join(path, entry.name);
    if (entry.isDirectory()) Object.assign(map, await tree(file, name + "/"));
    else if (entry.isFile()) {
      const b = await fs.readFile(file);
      map[name] = {
        sha256: crypto.createHash("sha256").update(b).digest("hex"),
        bytes: b.length,
      };
    }
  }
  return map;
}
function passed(label) {
  groups.push(label);
  console.log("PASS " + label);
}
const U = "11000000-0000-4000-8000-000000000001",
  V = "11000000-0000-4000-8000-000000000002",
  S = "22000000-0000-4000-8000-000000000001",
  C = "33000000-0000-4000-8000-000000000001",
  D = "33000000-0000-4000-8000-000000000002",
  O = "44000000-0000-4000-8000-000000000001";
const when = "2026-09-10T12:00:00Z";
const retentionFamilies = [
  "statements",
  "archives",
  "retained_owner_associations",
  "invoice_identity_reviews",
  "unqualified_invoice_owner_observations",
];
const retentionAt = "2026-09-11 00:00:00.123456+00";
function retentionRow(family, n = 0) {
  const number = `literal/${n}`;
  if (family === "statements")
    return {
      number,
      review_due_at: retentionAt,
      authorized: false,
      assessment_json: null,
      historical_staff_assertion: null,
      issued_at: retentionAt,
    };
  if (family === "archives")
    return {
      number,
      kind: "invoice",
      source: "record_disposal",
      recorded_at: retentionAt,
      review_due_at: retentionAt,
      disposal_authorized: false,
      assessment_json: "null",
      disposal_started_at: retentionAt,
      file_removed_at: null,
    };
  if (family === "retained_owner_associations")
    return {
      number,
      kind: "",
      subject: U,
      observed_at: retentionAt,
      review_due_at: retentionAt,
      source: "  literal source  ",
    };
  if (family === "invoice_identity_reviews")
    return {
      number,
      reason: "",
      source_key: '|/"ä',
      observed_at: retentionAt,
      disposition: "pending_review",
      evidence_json:
        '{"n":900719925474099312345678901234567890,"text":"<img src=x onerror=alert(1)>"}',
    };
  if (family === "unqualified_invoice_owner_observations")
    return {
      number,
      subject: U,
      basis: "",
      evidence_hash: "not a hash /|",
      evidence_json: "null",
      qualified: false,
      observed_at: retentionAt,
    };
  throw Error("bad test family");
}
const retentionKeys = {
  statements: ["number"],
  archives: ["number", "kind"],
  retained_owner_associations: ["number", "kind", "subject"],
  invoice_identity_reviews: ["number", "reason", "source_key"],
  unqualified_invoice_owner_observations: [
    "number",
    "subject",
    "basis",
    "evidence_hash",
  ],
};
function retentionAfter(family, row) {
  return {
    at: row.review_due_at ?? row.observed_at,
    ...Object.fromEntries(retentionKeys[family].map((key) => [key, row[key]])),
  };
}
function retentionResult(
  family = "statements",
  size = 1,
  exhausted = true,
  offset = 0,
) {
  const rows = Array.from({ length: size }, (_, n) =>
    retentionRow(family, n + offset),
  );
  return {
    protocol: 1,
    family,
    limit: 100,
    observed_at: retentionAt,
    semantics: "live_queue",
    rows,
    next_cursor: exhausted
      ? null
      : { protocol: 1, family, after: retentionAfter(family, rows.at(-1)) },
    exhausted,
  };
}

let retentionMode = "",
  retentionHeld = null,
  capacityDeny = 0;

const expiry = 2147483647;
const token = (marker, exp = expiry) =>
  `e30.${Buffer.from(JSON.stringify({ uid: U, sid: S, exp })).toString("base64url")}.${marker}`;
// Tokens this fixture has issued, those it refuses because they ran out, and
// the renewals it has answered.
const issued = new Set([token("a"), token("b")]),
  ranOut = new Set(),
  renewals = [];
const user = {
  id: U,
  name: "Synthetic Admin",
  display_name: "Synthetic Admin",
  email: "staff@example.invalid",
  admin: true,
  enabled: true,
  email_verified: true,
};
const session = { id: S, user_id: U, mfa_verified: true };
const row = (id = C, subject = U) => ({
  id,
  subject,
  erased_at: null,
  closed_at: null,
  assigned_to: null,
  inventory: { backend: "pending" },
  review_reason: "SYNTHETIC ORIGINAL EVIDENCE",
  due_at: when,
  review_due_at: when,
});
const capacity = (id, subject) => ({
  protocol: 1,
  case_id: id,
  subject,
  observed_at: when,
  currency: "EUR",
  units_per_eur: 100,
  coin_policy: "fungible_reward_first",
  captured_purchase_units: "9007199254740993",
  captured_basis: {
    kind: "live_original_claimant_capture_records",
    live_captured_record_count: "1",
    evidence_id: null,
    recorded_at: null,
  },
  historic_prior_refund_status: "unknown",
  historic_prior_refund_units: null,
  historic_prior_refund_review: null,
  known_reserved_purchase_capacity_units: "0",
  known_uncertain_purchase_capacity_units: "0",
  known_recorded_completed_purchase_capacity_units: "0",
  unknown_reservation_capacity_count: "0",
  remaining_purchase_capacity: null,
  obligations: [
    {
      id: O,
      source: "events",
      source_key: "original",
      component: "service",
      status: "pending_evidence",
      units: null,
      cash_units: null,
      remaining_units: null,
      remaining_cash_units: null,
      counted_reservation_units: "0",
      counted_cash_reservation_units: "0",
    },
  ],
  reservations: [],
});
const cmd = (method, params = {}) => browser.cmd(method, params);
async function ev(expression) {
  const r = await cmd("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  assert(!r.exceptionDetails, JSON.stringify(r.exceptionDetails));
  return r.result.value;
}
async function until(expression, timeout = 20000) {
  const end = Date.now() + timeout;
  while (!(await ev(`Boolean(${expression})`))) {
    assert(Date.now() < end, expression);
    await delay(50);
  }
}
async function click(selector) {
  await until(`document.querySelector(${JSON.stringify(selector)})`);
  await ev(
    `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'})`,
  );
  let previous, box;
  const end = Date.now() + 20000;
  while (true) {
    box = await ev(
      `(()=>{const e=document.querySelector(${JSON.stringify(selector)}),r=e.getBoundingClientRect();return {...r.toJSON(),hit:r.width>0&&r.height>0&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};})()`,
    );
    if (
      box.hit &&
      previous &&
      ["x", "y", "width", "height"].every(
        (k) => Math.abs(box[k] - previous[k]) < 0.1,
      )
    )
      break;
    assert(Date.now() < end, "stable pointer target " + selector);
    previous = box;
    await delay(100);
  }
  for (const type of ["mousePressed", "mouseReleased"])
    await cmd("Input.dispatchMouseEvent", {
      type,
      x: box.x + box.width / 2,
      y: box.y + box.height / 2,
      button: "left",
      clickCount: 1,
    });
  await delay(70);
}
async function input(selector, value) {
  await ev(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.value=${JSON.stringify(value)};e.dispatchEvent(new Event('input',{bubbles:true}));e.dispatchEvent(new Event('change',{bubbles:true}));})()`,
  );
  await delay(60);
}
async function fulfill(
  requestId,
  data,
  status = 200,
  mime = "application/json",
) {
  const body = typeof data === "string" ? data : JSON.stringify(data);
  const raw = Buffer.from(body),
    sha256 = crypto.createHash("sha256").update(raw).digest("hex");
  responses.push({ requestId, status, mime, sha256, bytes: raw.length });
  await cmd("Fetch.fulfillRequest", {
    requestId,
    responseCode: status,
    responseHeaders: [
      { name: "Content-Type", value: mime },
      { name: "Access-Control-Allow-Origin", value: "*" },
      {
        name: "Access-Control-Allow-Headers",
        value: "Authorization, Content-Type",
      },
      {
        name: "Access-Control-Allow-Methods",
        value: "GET, POST, PUT, OPTIONS",
      },
    ],
    body: Buffer.from(body).toString("base64"),
  });
}
async function intercept({ request, requestId }) {
  const url = new URL(request.url);
  if (url.origin === app) return cmd("Fetch.continueRequest", { requestId });
  if (url.protocol === "data:" || url.protocol === "blob:")
    return cmd("Fetch.continueRequest", { requestId });
  if (url.origin !== api) {
    errors.push({ externalAttempt: url.href });
    return cmd("Fetch.failRequest", {
      requestId,
      errorReason: "BlockedByClient",
    });
  }
  if (
    directNext &&
    request.method === "GET" &&
    url.pathname ===
      `/shop/claims/admin/cases/${C}/documents/invoice/10000000/original`
  ) {
    const authorization =
      request.headers.Authorization || request.headers.authorization;
    assert(
      [`Bearer ${token("a")}`, `Bearer ${token("b")}`].includes(authorization),
    );
    expectedDirect.push({
      method: "GET",
      path: url.pathname,
      status: directNext,
      authorization,
    });
    directNext = 0;
    return cmd("Fetch.continueRequest", { requestId });
  }
  const body = request.postData ? JSON.parse(request.postData) : null;
  const bearer = (
    request.headers.Authorization ||
    request.headers.authorization ||
    ""
  ).replace("Bearer ", "");
  records.push({
    requestId,
    raw: url.pathname.startsWith("/auth/session")
      ? null
      : (request.postData ?? null),
    method: request.method,
    path: url.pathname,
    bearer,
    body:
      url.pathname === "/auth/sessions"
        ? { syntheticLogin: true, mfa: !!body?.mfa_code }
        : url.pathname === "/auth/session"
          ? { syntheticRenewal: true }
          : body,
  });
  if (request.method === "OPTIONS") return fulfill(requestId, "", 204);
  if (url.pathname === "/auth/oauth/providers" && request.method === "GET")
    return fulfill(requestId, []);
  if (url.pathname === `/auth/users/${U}` && request.method === "GET")
    return fulfill(requestId, user);
  if (url.pathname === "/auth/sessions" && request.method === "POST") {
    assert.equal(body.name_or_email, "staff@example.invalid");
    assert.equal(body.password, "synthetic-password");
    if (!body.mfa_code)
      return fulfill(requestId, { detail: "invalid code" }, 401);
    assert.equal(body.mfa_code, "123456");
    return fulfill(requestId, {
      user,
      session,
      access_token: token("a"),
      refresh_token: "synthetic-refresh",
    });
  }
  // The dashboard's ordinary renewal: the refresh token goes in, a new pair
  // comes out. Each renewed token outlives the one before by a day.
  if (url.pathname === "/auth/session" && request.method === "PUT") {
    assert.equal(typeof body.refresh_token, "string");
    assert.equal(bearer, "");
    const renewed = token(
      "renewed" + (renewals.length + 1),
      expiry + 86400 * (renewals.length + 1),
    );
    issued.add(renewed);
    renewals.push(renewed);
    return fulfill(requestId, {
      user,
      session,
      access_token: renewed,
      refresh_token: "synthetic-refresh-" + renewals.length,
    });
  }
  assert(issued.has(bearer), "captured fixture proof");
  if (ranOut.has(bearer)) return fulfill(requestId, {}, 401);
  // The navigation counts what waits: one of two declarations is unprocessed.
  if (url.pathname === "/contracts/declarations" && request.method === "GET") {
    assert.equal(url.search, "?limit=100&offset=0");
    return fulfill(requestId, {
      total: 2,
      declarations: [
        { id: C, processed_at: null },
        { id: D, processed_at: when },
      ],
    });
  }
  if (
    url.pathname === "/shop/claims/admin/retention_page" &&
    request.method === "POST"
  ) {
    assert.deepEqual(Object.keys(body).sort(), ["cursor", "family", "limit"]);
    assert(retentionFamilies.includes(body.family));
    assert.equal(body.limit, 100);
    if (body.cursor)
      assert.deepEqual(
        body.cursor,
        retentionResult(body.family, 100, false).next_cursor,
      );
    const mode = retentionMode;
    retentionMode = "";
    if (mode === "hold") {
      retentionHeld = { requestId, body };
      return;
    }
    if (mode === "denial") return fulfill(requestId, {}, 401);
    if (mode === "malformed") return fulfill(requestId, { rows: [] });
    if (mode === "empty")
      return fulfill(requestId, retentionResult(body.family, 0));
    return fulfill(
      requestId,
      retentionResult(
        body.family,
        body.cursor ? 1 : 100,
        !!body.cursor,
        body.cursor ? 100 : 0,
      ),
    );
  }
  if (
    url.pathname === "/shop/claims/admin/determination_status" &&
    request.method === "POST"
  ) {
    assert.deepEqual(Object.keys(body).sort(), [
      "case_id",
      "command_id",
      "obligation_id",
      "subject",
    ]);
    assert.equal(body.case_id, C);
    assert.equal(body.subject, U);
    assert.equal(body.obligation_id, O);
    if (determinationDeny) {
      determinationDeny = false;
      return fulfill(requestId, {}, 401);
    }
    const current = {
      protocol: 1,
      case_id: C,
      subject: U,
      observed_at: "2026-09-11 12:00:00.123456+00",
      obligation: {
        id: O,
        source: "backend",
        source_key: "SYNTHETIC-ORIGINAL",
        component: "",
        status: "pending_evidence",
        units: null,
        cash_units: null,
        original_json: "9007199254740993",
        determination_json: null,
      },
      journal: null,
    };
    if (body.command_id !== null) {
      assert(determinationOriginal);
      assert.equal(
        body.command_id,
        JSON.parse(determinationOriginal).command_id,
      );
      if (determinationHistory) {
        current.obligation.status = "rejected";
        current.obligation.units = "2";
        current.obligation.determination_json = '{"later":"synthetic"}';
        current.journal = {
          id: "-9223372036854775808",
          case_id: C,
          obligation_id: O,
          actor: U,
          command_id: body.command_id,
          kind: "determine",
          request_json: JSON.stringify(
            Object.fromEntries(
              Object.entries(JSON.parse(determinationOriginal)).reverse(),
            ),
          ),
          result_json: JSON.stringify({
            obligation_id: O,
            status: "established",
            paid: false,
          }),
          recorded_at: "infinity",
        };
      }
    }
    return fulfill(requestId, current);
  }
  if (
    url.pathname === "/shop/claims/admin/determine" &&
    request.method === "POST"
  ) {
    assert.deepEqual(Object.keys(body).sort(), [
      "assessment",
      "case_id",
      "cash_units",
      "command_id",
      "evidence",
      "expected_obligation",
      "obligation_id",
      "subject",
      "units",
    ]);
    assert.equal(body.case_id, C);
    assert.equal(body.subject, U);
    assert.equal(body.obligation_id, O);
    assert.equal(body.units, "9007199254740993");
    assert.equal(body.cash_units, null);
    assert.deepEqual(body.expected_obligation, {
      status: "pending_evidence",
      units: null,
      cash_units: null,
      determination_json: null,
    });
    determinationPosts.push({
      raw: request.postData,
      body,
      authorization:
        request.headers.Authorization || request.headers.authorization,
    });
    if (determinationOriginal !== null)
      assert.equal(request.postData, determinationOriginal);
    else determinationOriginal = request.postData;
    const stored = await ev(
      `JSON.parse(sessionStorage.getItem('bootstrap.staff-determination.v1.'+${JSON.stringify(body.command_id)}))`,
    );
    assert(stored.uncertain);
    assert.equal(stored.body_json, request.postData);
    assert.equal(stored.actor, U);
    if (determinationLose) {
      determinationLose = false;
      return cmd("Fetch.failRequest", {
        requestId,
        errorReason: "ConnectionClosed",
      });
    }
    return fulfill(requestId, {
      obligation_id: O,
      status: "established",
      paid: false,
    });
  }
  if (
    url.pathname === "/shop/claims/admin/hold_queue" &&
    request.method === "POST"
  ) {
    assert.deepEqual(body, { version: 1, limit: 100, cursor: null });
    if (holdDeny) {
      holdDeny = false;
      return fulfill(requestId, {}, 401);
    }
    const h = {
      case_id: C,
      subject: O,
      hold: { kind: "financial_document", record_id: " R10000000\n" },
      incarnation_id: holdRecreated
        ? D
        : "55000000-0000-4000-8000-000000000001",
      review_version: "0",
      // Due until it is recreated with a later date.
      review_due_at: holdRecreated
        ? "2031-01-01 00:00:00+00"
        : "2026-09-01 00:00:00+00",
      basis: "Synthetic entire original hold basis <script>plain text</script>",
      last_review: null,
    };
    return fulfill(requestId, {
      version: 1,
      queue: "four_existing_hold_families",
      mode: "live",
      observed_at: "2026-09-11 12:00:00+00",
      rows: [h],
      next_cursor: null,
      exhausted: true,
    });
  }
  if (
    url.pathname === "/shop/claims/admin/hold_review" &&
    request.method === "POST"
  ) {
    assert.deepEqual(Object.keys(body).sort(), [
      "assessment",
      "case_id",
      "command_id",
      "decision",
      "expected",
      "hold",
      "next_review_at",
      "review_scope",
      "subject",
      "version",
    ]);
    assert.equal(body.case_id, C);
    assert.equal(body.subject, O);
    assert.equal(body.decision, "keep");
    assert.equal(body.review_scope, "entire_existing_hold");
    assert.equal(body.hold.record_id, " R10000000\n");
    assert.equal(body.expected.review_version, "0");
    assert.equal(body.next_review_at, "2030-10-10T10:30:00.123456+01:30");
    holdPosts.push({
      raw: request.postData,
      body,
      authorization:
        request.headers.Authorization || request.headers.authorization,
    });
    if (holdLose) {
      holdLose = false;
      return cmd("Fetch.failRequest", {
        requestId,
        errorReason: "ConnectionClosed",
      });
    }
    return fulfill(requestId, {
      version: 1,
      command_id: body.command_id,
      case_id: C,
      subject: O,
      hold: body.hold,
      incarnation_id: body.expected.incarnation_id,
      previous_review_version: "0",
      review_version: "1",
      previous_review_due_at: "infinity",
      next_review_at: "2030-10-10 09:00:00.123456+00",
      recorded_at: "2026-09-11 12:00:00+00",
      status: "review_recorded",
      hold_kept: true,
      record_deleted: false,
      claims_satisfied: false,
    });
  }
  if (
    url.pathname === "/shop/claims/admin/queue" &&
    request.method === "POST"
  ) {
    assert.deepEqual(Object.keys(body), ["offset"]);
    return fulfill(requestId, body.offset === 0 ? [row(), row(D, V)] : []);
  }
  if (
    url.pathname === "/shop/claims/admin/detail" &&
    request.method === "POST"
  ) {
    assert.deepEqual(Object.keys(body), ["subject"]);
    assert([U, V].includes(body.subject));
    if (holdNext === "detail") {
      holdNext = "";
      held = { requestId, kind: "detail" };
      return;
    }
    return fulfill(
      requestId,
      `{"case":${JSON.stringify(body.subject === U ? row() : row(D, V))},"original_units":9007199254740993,"evidence":"<script>escaped synthetic text</script>"}`,
    );
  }
  if (
    url.pathname === "/shop/claims/admin/cash_capacity" &&
    request.method === "POST"
  ) {
    assert.deepEqual(Object.keys(body).sort(), ["case_id", "subject"]);
    assert(
      (body.case_id === C && body.subject === U) ||
        (body.case_id === D && body.subject === V),
    );
    if (capacityDeny) {
      const status = capacityDeny;
      capacityDeny = 0;
      return fulfill(requestId, {}, status);
    }
    return fulfill(requestId, capacity(body.case_id, body.subject));
  }
  if (
    url.pathname ===
      `/shop/claims/admin/cases/${C}/documents/invoice/10000000/original` &&
    request.method === "GET"
  ) {
    if (holdNext === "document") {
      holdNext = "";
      held = { requestId, kind: "document" };
      return;
    }
    return fulfill(
      requestId,
      "%PDF-1.4\nSYNTHETIC ORIGINAL BYTES\n",
      200,
      "application/pdf",
    );
  }
  if (
    url.pathname ===
      `/shop/claims/admin/cases/${C}/documents/purchase/${O}/confirmation` &&
    request.method === "GET"
  )
    return fulfill(
      requestId,
      "SYNTHETIC ORIGINAL CONFIRMATION\n",
      200,
      "text/plain; charset=utf-8",
    );
  errors.push({ unexpected: url.pathname, method: request.method });
  return fulfill(requestId, {}, 599);
}
async function panel(name, selector) {
  await ev(
    `document.querySelector(${JSON.stringify(selector)}).scrollIntoView({block:'center',behavior:'instant'})`,
  );
  await delay(80);
  const sample = await ev(
    `(()=>{const e=document.querySelector(${JSON.stringify(selector)});e.focus();const measured=e.querySelector('.label')||e,s=getComputedStyle(measured);let p=measured,bg='rgba(0, 0, 0, 0)';while(p&&bg==='rgba(0, 0, 0, 0)'){bg=getComputedStyle(p).backgroundColor;p=p.parentElement;}return {foreground:s.color,background:bg,outline:s.outlineWidth,focused:document.activeElement===e,disabled:e.disabled||false,text:e.innerText||e.value};})()`,
  );
  const luminance = (color) => {
    const rgb = color
      .match(/[\d.]+/g)
      .slice(0, 3)
      .map(Number)
      .map((x) => {
        x /= 255;
        return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
      });
    return rgb[0] * 0.2126 + rgb[1] * 0.7152 + rgb[2] * 0.0722;
  };
  const a = luminance(sample.foreground),
    b = luminance(sample.background);
  sample.contrast = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  assert(sample.contrast >= 4.5, JSON.stringify(sample));
  if (!sample.disabled) assert(sample.focused);
  panels.push({ name, selector, ...sample });
  const shot = await cmd("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: false,
  });
  await fs.writeFile(
    join(run, name + ".png"),
    Buffer.from(shot.data, "base64"),
  );
}
async function holdJourney(language) {
  holdRecreated = false;
  await click('a[href="/dashboard/commercial"]');
  await until(`document.querySelector('[data-hold-review]')`);
  await ev(
    `Object.keys(sessionStorage).filter(k=>k.startsWith('bootstrap.staff-hold-review.v1.')).forEach(k=>sessionStorage.removeItem(k))`,
  );
  const from = holdPosts.length;
  // The records of a case are listed once that case is open.
  await until(`document.querySelector('[data-todo]')`);
  assert(!(await ev(`!!document.querySelector('[data-hold-row]')`)));
  await click(`[data-case="${C}"]`);
  await until(`document.querySelector('[data-hold-row]')`);
  assert(await ev(`document.querySelector('[data-hold-next]').disabled`));
  await panel(language + "-hold-head", "[data-hold-head]");
  await click("[data-hold-head]");
  await until(`document.querySelector('[data-hold-row]')`);
  await click("[data-hold-row]");
  await until(`document.querySelector('[data-hold-selected]')`);
  assert(
    await ev(
      `document.querySelector('[data-hold-selected]').textContent.includes('<script>plain text</script>')`,
    ),
  );
  await input(
    "[data-hold-assessment]",
    "  Synthetic human assessment covering the entire existing hold.  ",
  );
  await input("[data-hold-date]", "2030-10-10T10:30:00.123456+01:30");
  // Coming back to the window keeps the case and what was typed while the
  // session is still the same one.
  await ev(
    `(()=>{window.dispatchEvent(new Event('focus'));document.dispatchEvent(new Event('visibilitychange'));})()`,
  );
  await delay(200);
  result[language + "Return"] = await ev(
    `({selected:!!document.querySelector('[data-selected]'),record:!!document.querySelector('[data-hold-selected]'),assessment:document.querySelector('[data-hold-assessment]')?.value,date:document.querySelector('[data-hold-date]')?.value})`,
  );
  assert.deepEqual(result[language + "Return"], {
    selected: true,
    record: true,
    assessment:
      "  Synthetic human assessment covering the entire existing hold.  ",
    date: "2030-10-10T10:30:00.123456+01:30",
  });
  await click("[data-hold-scope]");
  for (const type of ["keyDown", "keyUp"])
    await cmd("Input.dispatchKeyEvent", {
      type,
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
  const keyboard = await ev(
    `(()=>{const e=document.querySelector('[data-hold-prepare]'),s=getComputedStyle(e);return {active:document.activeElement===e,visible:e.matches(':focus-visible'),outline:s.outlineWidth,style:s.outlineStyle};})()`,
  );
  assert(keyboard.active && keyboard.visible);
  assert.equal(keyboard.outline, "3px");
  assert.equal(keyboard.style, "solid");
  result[language + "HoldKeyboard"] = keyboard;
  await panel(language + "-hold-date", "[data-hold-date]");
  await panel(language + "-hold-save", "[data-hold-prepare]");
  await click("[data-hold-prepare]");
  await until(`document.querySelector('[data-hold-command]')`);
  const original = await ev(
    `JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find(k=>k.startsWith('bootstrap.staff-hold-review.v1.'))))`,
  );
  assert.equal(original.uncertain, false);
  assert.equal(original.actor, U);
  assert.equal(holdPosts.length, from);
  await click("[data-hold-export]");
  const filename =
    "hold-review-" + JSON.parse(original.body_json).command_id + ".json";
  for (let n = 0; ; n++) {
    try {
      await fs.access(join(downloadPath, filename));
      break;
    } catch {
      assert(n < 200);
      await delay(30);
    }
  }
  const recovery = join(run, "hold-original-" + language + ".json");
  await fs.copyFile(join(downloadPath, filename), recovery);
  await fs.unlink(join(downloadPath, filename));
  assert.equal(
    JSON.parse(await fs.readFile(recovery, "utf8")).body_json,
    original.body_json,
  );
  holdLose = true;
  await click("[data-hold-send]");
  await until(
    `document.querySelector('[data-hold-error]')&&!document.querySelector('[data-hold-send]').disabled`,
  );
  assert(!(await ev(`!!document.querySelector('[data-hold-receipt]')`)));
  const lost = await ev(
    `JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find(k=>k.startsWith('bootstrap.staff-hold-review.v1.'))))`,
  );
  assert(lost.uncertain);
  assert.equal(lost.body_json, original.body_json);
  await click('a[href="/dashboard"]');
  await until(`!document.querySelector('[data-commercial]')`);
  await ev(
    `Object.keys(sessionStorage).filter(k=>k.startsWith('bootstrap.staff-hold-review.v1.')).forEach(k=>sessionStorage.removeItem(k))`,
  );
  // The page reads its lists when it opens. Deny that read, so that the retry
  // below runs without any listed record.
  holdDeny = true;
  const listReads = () =>
    records.filter(
      (x) => x.path === "/shop/claims/admin/queue" && x.method === "POST",
    ).length;
  const readsBeforeDenial = listReads();
  await click('a[href="/dashboard/commercial"]');
  await until(`document.querySelector('[data-hold-import]')`);
  await until(`document.querySelector('[data-commercial] > [role="alert"]')`);
  assert(!holdDeny);
  assert(!(await ev(`!!document.querySelector('[data-case]')`)));
  // A refusal is not followed by a read the administrator did not ask for.
  await delay(300);
  assert.equal(listReads(), readsBeforeDenial + 1);
  const doc = await cmd("DOM.getDocument"),
    file = await cmd("DOM.querySelector", {
      nodeId: doc.root.nodeId,
      selector: "[data-hold-import]",
    });
  const older = structuredClone(original),
    olderBody = JSON.parse(older.body_json);
  olderBody.command_id = "77000000-0000-4000-8000-000000000001";
  older.body_json = JSON.stringify(olderBody);
  const olderFile = join(run, "hf1-held-" + language + ".json");
  await fs.writeFile(olderFile, JSON.stringify(older));
  await ev(
    `(()=>{const original=File.prototype.text;window.__hf1OriginalText=original;File.prototype.text=function(...args){if(!this.name.startsWith('hf1-held-'))return original.apply(this,args);return original.apply(this,args).then(raw=>new Promise(resolve=>{window.__hf1File={ready:true,finish:()=>resolve(raw)};}));};})()`,
  );
  await cmd("DOM.setFileInputFiles", {
    nodeId: file.nodeId,
    files: [olderFile],
  });
  await until(`window.__hf1File?.ready`);
  assert(!(await ev(`!!document.querySelector('[data-hold-command]')`)));
  await cmd("DOM.setFileInputFiles", {
    nodeId: file.nodeId,
    files: [recovery],
  });
  await until(`document.querySelector('[data-hold-command]')`);
  const beforeLate = await ev(
    `({body:document.querySelector('[data-hold-body]').textContent,records:Object.keys(sessionStorage).filter(k=>k.startsWith('bootstrap.staff-hold-review.v1.')).map(k=>[k,sessionStorage.getItem(k)])})`,
  );
  await ev(`__hf1File.finish();File.prototype.text=__hf1OriginalText`);
  await delay(80);
  const afterLate = await ev(
    `({body:document.querySelector('[data-hold-body]').textContent,records:Object.keys(sessionStorage).filter(k=>k.startsWith('bootstrap.staff-hold-review.v1.')).map(k=>[k,sessionStorage.getItem(k)])})`,
  );
  assert.deepEqual(afterLate, beforeLate);
  assert.equal(afterLate.records.length, 1);
  assert.equal(afterLate.body, original.body_json);
  result[language + "HF1Import"] = {
    olderCommand: olderBody.command_id,
    selectedCommand: JSON.parse(original.body_json).command_id,
    beforeLate,
    afterLate,
    note: "Actual component File.text await uses a deliberately deferred browser File.text result; no older import persisted or selected, then explicit original retry proceeds.",
  };
  assert(!(await ev(`!!document.querySelector('[data-hold-queue]')`)));
  const imported = await ev(
    `JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find(k=>k.startsWith('bootstrap.staff-hold-review.v1.'))))`,
  );
  assert(imported.uncertain);
  assert.equal(imported.body_json, original.body_json);
  await panel(language + "-hold-retry", "[data-hold-send]");
  await click("[data-hold-send]");
  await until(`document.querySelector('[data-hold-receipt]')`);
  assert.equal(holdPosts.length, from + 2);
  assert(holdPosts.slice(from).every((p) => p.raw === original.body_json));
  holdRecreated = true;
  // A confirmed review makes the page read its lists again.
  await click(`[data-case="${C}"]`);
  await click("[data-hold-head]");
  await until(
    `document.querySelector('[data-hold-row]')?.textContent.includes('2031')`,
  );
  await click("[data-hold-row]");
  await until(`document.querySelector('[data-hold-selected]')`);
  assert(
    await ev(
      `document.querySelector('[data-hold-selected]').textContent.includes(${JSON.stringify(D)})`,
    ),
  );
  assert(
    await ev(
      `document.querySelector('[data-hold-receipt]').textContent.includes('2030-10-10 09:00:00.123456+00')`,
    ),
  );
  await click("[data-load-detail]");
  await until(`document.querySelector('[data-detail]')`);
  holdDeny = true;
  await click("[data-hold-head]");
  await until(
    `!document.querySelector('[data-hold-queue]')&&!document.querySelector('[data-selected]')`,
  );
  assert(await ev(`document.cookie.includes('accessToken=')`));
  assert(
    await ev(
      `document.querySelector('[data-hold-command]').textContent.includes(${JSON.stringify(JSON.parse(original.body_json).command_id)})`,
    ),
  );
  result[language + "HoldRecovery"] = {
    original,
    lost,
    imported,
    posts: holdPosts.slice(from),
    saved: await ev(
      `JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find(k=>k.startsWith('bootstrap.staff-hold-review.v1.'))))`,
    ),
  };
  await panel(language + "-hold-preserved", "[data-hold-export]");
  await click('a[href="/dashboard"]');
  await until(`!document.querySelector('[data-commercial]')`);
  passed(
    language +
      ": explicit hold save/export, lost reply, fresh-storage older-file import, exact retry without live row, recreated hold/history separation, shared denial",
  );
}
async function determinationJourney(language) {
  determinationLose = false;
  determinationHistory = false;
  determinationOriginal = null;
  const from = determinationPosts.length;
  await click('a[href="/dashboard/commercial"]');
  await until(`document.querySelector('[data-determination]')`);
  await ev(
    `Object.keys(sessionStorage).filter(k=>k.startsWith('bootstrap.staff-determination.v1.')).forEach(k=>sessionStorage.removeItem(k))`,
  );
  await click("[data-load-queue]");
  await until(`document.querySelector('[data-case="${C}"]')`);
  await click(`[data-case="${C}"]`);
  // The items of the case are listed with its amounts; one click opens one.
  await click(`[data-obligation="${O}"]`);
  await until(`document.querySelector('[data-determination-live]')`);
  assert.equal(
    await ev(`document.querySelector('[data-determination-obligation]').value`),
    O,
  );
  assert.equal(
    await ev(
      `document.querySelector('[data-determination-original]').textContent`,
    ),
    "9007199254740993",
  );
  await input("[data-determination-units]", "9007199254740993");
  await input(
    "[data-determination-assessment]",
    "  Synthetic operator assessment with exact original evidence.  ",
  );
  await input(
    "[data-determination-summary]",
    "Synthetic original evidence, not a payment.",
  );
  await input("[data-determination-reference-kind]", "original");
  await input("[data-determination-reference]", "SYNTHETIC-ORIGINAL");
  await click("[data-determination-confirm]");
  for (const type of ["keyDown", "keyUp"])
    await cmd("Input.dispatchKeyEvent", {
      type,
      key: "Tab",
      code: "Tab",
      windowsVirtualKeyCode: 9,
    });
  const keyboard = await ev(
    `(()=>{const e=document.querySelector('[data-determination-prepare]'),s=getComputedStyle(e);return {active:document.activeElement===e,visible:e.matches(':focus-visible'),outline:s.outlineWidth,style:s.outlineStyle};})()`,
  );
  assert(keyboard.active && keyboard.visible);
  assert.equal(keyboard.outline, "3px");
  result[language + "DeterminationKeyboard"] = keyboard;
  await panel(language + "-determination-units", "[data-determination-units]");
  await panel(
    language + "-determination-prepare",
    "[data-determination-prepare]",
  );
  await click("[data-determination-prepare]");
  await until(`document.querySelector('[data-determination-command]')`);
  const original = await ev(
    `JSON.parse(sessionStorage.getItem(Object.keys(sessionStorage).find(k=>k.startsWith('bootstrap.staff-determination.v1.'))))`,
  );
  assert.equal(original.uncertain, false);
  assert.equal(original.actor, U);
  assert.equal(determinationPosts.length, from);
  await click("[data-determination-download]");
  const filename = "determination-" + original.command_id + ".json";
  for (let n = 0; ; n++) {
    try {
      await fs.access(join(downloadPath, filename));
      break;
    } catch {
      assert(n < 200);
      await delay(30);
    }
  }
  const recovery = join(run, "determination-original-" + language + ".json");
  await fs.copyFile(join(downloadPath, filename), recovery);
  await fs.unlink(join(downloadPath, filename));
  assert.equal(
    JSON.parse(await fs.readFile(recovery, "utf8")).body_json,
    original.body_json,
  );
  determinationLose = true;
  await click("[data-determination-send]");
  await until(
    `document.querySelector('[data-determination-error]')&&!document.querySelector('[data-determination-send]').disabled`,
  );
  const lost = await ev(
    `JSON.parse(sessionStorage.getItem('bootstrap.staff-determination.v1.'+${JSON.stringify(original.command_id)}))`,
  );
  assert(lost.uncertain);
  assert.equal(lost.body_json, original.body_json);
  assert(
    !(await ev(`!!document.querySelector('[data-determination-receipt]')`)),
  );
  await click('a[href="/dashboard"]');
  await until(`!document.querySelector('[data-commercial]')`);
  await ev(
    `Object.keys(sessionStorage).filter(k=>k.startsWith('bootstrap.staff-determination.v1.')).forEach(k=>sessionStorage.removeItem(k))`,
  );
  await click('a[href="/dashboard/commercial"]');
  await until(`document.querySelector('[data-determination-import]')`);
  const doc = await cmd("DOM.getDocument"),
    file = await cmd("DOM.querySelector", {
      nodeId: doc.root.nodeId,
      selector: "[data-determination-import]",
    }),
    older = structuredClone(original),
    oldBody = JSON.parse(older.body_json);
  older.command_id = oldBody.command_id =
    "77000000-0000-4000-8000-000000000003";
  older.body_json = JSON.stringify(oldBody);
  const olderFile = join(run, "determination-held-" + language + ".json");
  await fs.writeFile(olderFile, JSON.stringify(older));
  await ev(
    `(()=>{const original=File.prototype.text;window.__determinationOriginalText=original;File.prototype.text=function(...args){if(!this.name.startsWith('determination-held-'))return original.apply(this,args);return original.apply(this,args).then(raw=>new Promise(resolve=>{window.__determinationFile={ready:true,finish:()=>resolve(raw)};}));};})()`,
  );
  await cmd("DOM.setFileInputFiles", {
    nodeId: file.nodeId,
    files: [olderFile],
  });
  await until(`window.__determinationFile?.ready`);
  await cmd("DOM.setFileInputFiles", {
    nodeId: file.nodeId,
    files: [recovery],
  });
  await until(`document.querySelector('[data-determination-command]')`);
  const beforeLate = await ev(
    `({body:document.querySelector('[data-determination-body]').textContent,records:Object.keys(sessionStorage).filter(k=>k.startsWith('bootstrap.staff-determination.v1.')).map(k=>[k,sessionStorage.getItem(k)])})`,
  );
  await ev(
    `__determinationFile.finish();File.prototype.text=__determinationOriginalText`,
  );
  await delay(80);
  const afterLate = await ev(
    `({body:document.querySelector('[data-determination-body]').textContent,records:Object.keys(sessionStorage).filter(k=>k.startsWith('bootstrap.staff-determination.v1.')).map(k=>[k,sessionStorage.getItem(k)])})`,
  );
  assert.deepEqual(afterLate, beforeLate);
  assert.equal(afterLate.records.length, 1);
  assert.equal(afterLate.body, original.body_json);
  const imported = JSON.parse(afterLate.records[0][1]);
  assert(imported.uncertain);
  assert.equal(imported.receipts.length, 0);
  assert(!(await ev(`!!document.querySelector('[data-determination-live]')`)));
  await click("[data-determination-reconcile]");
  await until(`document.querySelector('[data-determination-no-journal]')`);
  assert(
    !(await ev(`!!document.querySelector('[data-determination-receipt]')`)),
  );
  await panel(
    language + "-determination-recovery",
    "[data-determination-send]",
  );
  await click("[data-determination-send]");
  await until(`document.querySelector('[data-determination-receipt]')`);
  assert.equal(determinationPosts.length, from + 2);
  assert(
    determinationPosts.slice(from).every((p) => p.raw === original.body_json),
  );
  determinationHistory = true;
  await click("[data-determination-reconcile]");
  await until(
    `document.querySelector('[data-determination-history]')?.dataset.status==='rejected'`,
  );
  assert(await ev(`!!document.querySelector('[data-determination-receipt]')`));
  await click("[data-load-queue]");
  await until(`document.querySelector('[data-case="${C}"]')`);
  await click(`[data-case="${C}"]`);
  await click("[data-load-detail]");
  await until(`document.querySelector('[data-detail]')`);
  await click("[data-hold-head]");
  await until(`document.querySelector('[data-hold-queue]')`);
  determinationDeny = true;
  await click("[data-determination-reconcile]");
  await until(
    `!document.querySelector('[data-detail]')&&!document.querySelector('[data-hold-queue]')`,
  );
  assert(
    !(await ev(`!!document.querySelector('[data-determination-receipt]')`)),
  );
  assert(await ev(`document.cookie.includes('accessToken=')`));
  assert.equal(
    await ev(`document.querySelector('[data-determination-body]').textContent`),
    original.body_json,
  );
  result[language + "Determination"] = {
    original,
    lost,
    imported,
    beforeLate,
    afterLate,
    posts: determinationPosts.slice(from),
    saved: await ev(
      `JSON.parse(sessionStorage.getItem('bootstrap.staff-determination.v1.'+${JSON.stringify(original.command_id)}))`,
    ),
    note: "Synthetic intercepted status/mutation receipts; no real SQL or payment. Actual built File.text and native Fetch caller; direct denial streams remain separately counted.",
  };
  await panel(
    language + "-determination-preserved",
    "[data-determination-download]",
  );
  await click('a[href="/dashboard"]');
  await until(`!document.querySelector('[data-commercial]')`);
  passed(
    language +
      ": determination save/download/lost reply/fresh-storage deferred import/null-history/exact retry/current-history separation/shared denial",
  );
}
async function retentionJourney(language) {
  const from = records.length;
  const savedBefore = await ev(
    `Object.fromEntries(Object.keys(sessionStorage).filter(k=>k!=='vue-router:scroll').sort().map(k=>[k,sessionStorage.getItem(k)]))`,
  );
  await click('a[href="/dashboard/commercial"]');
  await until(`document.querySelector('[data-retention-page]')`);
  await until(`document.querySelector('[data-todo]')`);
  await delay(100);
  // Opening the page reads the cases and their records, never these lists.
  assert.equal(
    records.slice(from).filter((r) => r.path.endsWith("/retention_page"))
      .length,
    0,
  );
  assert(await ev(`document.querySelector('[data-retention-next]').disabled`));
  await click("[data-retention-open]");
  await panel(language + "-retention-family", "[data-retention-family]");
  for (const family of retentionFamilies) {
    const before = records.length;
    await input("[data-retention-family]", family);
    await delay(30);
    assert.equal(records.length, before);
    await click("[data-retention-first]");
    await until(
      `document.querySelectorAll('[data-retention-row]').length===100`,
    );
    assert.equal(
      await ev(
        `document.querySelector('[data-retention-observed]').textContent`,
      ),
      retentionAt,
    );
    assert(
      !(await ev(`document.querySelector('[data-retention-next]').disabled`)),
    );
    if (family === "invoice_identity_reviews") {
      assert.equal(
        await ev(`document.querySelector('[data-retention-raw]').textContent`),
        retentionRow(family).evidence_json,
      );
      assert(
        !(await ev(`!!document.querySelector('[data-retention-page] img')`)),
      );
    }
    if (
      family === "archives" ||
      family === "unqualified_invoice_owner_observations"
    )
      assert.equal(
        await ev(`document.querySelector('[data-retention-raw]').textContent`),
        "null",
      );
    await panel(language + "-retention-" + family, "[data-retention-next]");
    await click("[data-retention-next]");
    await until(`document.querySelectorAll('[data-retention-row]').length===1`);
    assert(
      await ev(`document.querySelector('[data-retention-next]').disabled`),
    );
    assert.deepEqual(
      records.at(-1).body.cursor,
      retentionResult(family, 100, false).next_cursor,
    );
    await click("[data-retention-restart]");
    await until(
      `document.querySelectorAll('[data-retention-row]').length===100`,
    );
    assert.equal(records.at(-1).body.cursor, null);
  }
  // Malformed success is unavailable, not a fabricated empty/exhausted page.
  retentionMode = "malformed";
  await click("[data-retention-next]");
  await until(`document.querySelector('[data-retention-error]')`);
  assert(
    !(await ev(`!!document.querySelector('[data-retention-observation]')`)),
  );
  retentionMode = "empty";
  await click("[data-retention-restart]");
  await until(`document.querySelector('[data-retention-empty]')`);
  retentionMode = "hold";
  await click("[data-retention-restart]");
  for (let n = 0; !retentionHeld; n++) {
    assert(n < 200);
    await delay(10);
  }
  await input("[data-retention-family]", "statements");
  await input(
    "[data-retention-family]",
    "unqualified_invoice_owner_observations",
  );
  await fulfill(
    retentionHeld.requestId,
    retentionResult(retentionHeld.body.family),
  );
  retentionHeld = null;
  await delay(100);
  assert(
    !(await ev(`!!document.querySelector('[data-retention-observation]')`)),
  );
  // Independent siblings are visibly cached before paging causes a shared denial.
  await click("[data-load-queue]");
  await until(`document.querySelector('[data-case="${C}"]')`);
  await click(`[data-case="${C}"]`);
  await click("[data-load-detail]");
  await click("[data-load-capacity]");
  await click("[data-hold-head]");
  await until(
    `document.querySelector('[data-detail]')&&document.querySelector('[data-capacity]')&&document.querySelector('[data-hold-queue]')`,
  );
  const beforePagingDenial = await ev(
    `({detail:!!document.querySelector('[data-detail]'),capacity:!!document.querySelector('[data-capacity]'),hold:!!document.querySelector('[data-hold-queue]')})`,
  );
  retentionMode = "denial";
  await click("[data-retention-first]");
  await until(
    `!document.querySelector('[data-detail]')&&!document.querySelector('[data-hold-queue]')&&!document.querySelector('[data-selected]')`,
  );
  assert.deepEqual(
    await ev(
      `Object.fromEntries(Object.keys(sessionStorage).filter(k=>k!=='vue-router:scroll').sort().map(k=>[k,sessionStorage.getItem(k)]))`,
    ),
    savedBefore,
  );
  await click("[data-load-queue]");
  await until(`document.querySelector('[data-case="${C}"]')`);
  await click(`[data-case="${C}"]`);
  await click("[data-retention-first]");
  await until(`document.querySelectorAll('[data-retention-row]').length===100`);
  const beforeSiblingDenial = await ev(
    `document.querySelectorAll('[data-retention-row]').length`,
  );
  capacityDeny = language === "de" ? 401 : 403;
  await click("[data-load-capacity]");
  await until(`!document.querySelector('[data-retention-observation]')`);
  assert(await ev(`document.cookie.includes('accessToken=')`));
  assert.deepEqual(
    await ev(
      `Object.fromEntries(Object.keys(sessionStorage).filter(k=>k!=='vue-router:scroll').sort().map(k=>[k,sessionStorage.getItem(k)]))`,
    ),
    savedBefore,
  );
  await panel(language + "-retention-denial", "[data-retention-first]");
  result[language + "Retention"] = {
    beforePagingDenial,
    beforeSiblingDenial,
    records: records.slice(from),
    savedBefore,
    savedAfter: await ev(
      `Object.fromEntries(Object.keys(sessionStorage).filter(k=>k!=='vue-router:scroll').sort().map(k=>[k,sessionStorage.getItem(k)]))`,
    ),
    note: "Synthetic intercepted page/denial responses; all five current schemas and 100/next/restart controls in actual built browser. No SQL ordering/eligibility or cross-page snapshot proof.",
  };
  await click('a[href="/dashboard"]');
  await until(`!document.querySelector('[data-commercial]')`);
  passed(
    language +
      ": five retention families, exact 100-boundary continuation/restart, malformed/empty distinction, family ABA and both-direction shared denial with saved histories unchanged",
  );
}
// Exactly one read of each count per load of the dashboard.
async function countsJourney(language) {
  holdRecreated = false;
  const reads = () => ({
    declarations: records.filter(
      (x) => x.path === "/contracts/declarations" && x.method === "GET",
    ).length,
    records: records.filter(
      (x) => x.path === "/shop/claims/admin/hold_queue" && x.method === "POST",
    ).length,
  });
  const since = (from) => {
    const now = reads();
    return {
      declarations: now.declarations - from.declarations,
      records: now.records - from.records,
    };
  };
  const metrics = (width, height) =>
    cmd("Emulation.setDeviceMetricsOverride", {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false,
    });
  // A dashboard that loads on the commercial page: the page's own read of the
  // record list is the only one.
  let from = reads();
  await cmd("Page.navigate", { url: app + "/dashboard/commercial" });
  await until(`document.querySelector('[data-todo]')`);
  await until(
    `document.querySelectorAll('[data-waiting-number]').length===2`,
  );
  await delay(400);
  assert.deepEqual(since(from), { declarations: 1, records: 1 });
  // On a small screen the links mount again whenever the menu opens. The
  // numbers stay, and nothing is read for them.
  await metrics(390, 844);
  from = reads();
  await cmd("Page.navigate", { url: app + "/dashboard" });
  const menu = `document.querySelector('section.fixed.left-0.top-0.z-50')`;
  await until(
    `${menu}&&document.querySelectorAll('[data-waiting-number]').length===2`,
  );
  await delay(900);
  assert.deepEqual(since(from), { declarations: 1, records: 1 });
  for (let n = 0; n < 3; n++) {
    for (const type of ["mousePressed", "mouseReleased"])
      await cmd("Input.dispatchMouseEvent", {
        type,
        x: 370,
        y: 450,
        button: "left",
        clickCount: 1,
      });
    await until(`!${menu}`);
    await delay(600);
    await click(".links section .cursor-pointer");
    await until(
      `${menu}&&document.querySelectorAll('[data-waiting-number]').length===2`,
    );
    await delay(900);
  }
  assert.deepEqual(since(from), { declarations: 1, records: 1 });
  result[language + "Counts"] = since(from);
  await metrics(1440, 1000);
  await cmd("Page.navigate", { url: app + "/dashboard" });
  await until(
    `document.querySelector('[data-commercial-nav]')&&getComputedStyle(document.querySelector('[data-commercial-nav]').closest('aside')).opacity==='1'`,
  );
  passed(
    language +
      ": one read of each count per dashboard load, none for the commercial page's own number and none when the menu opens",
  );
}
// A session that really is renewed: the token the page holds has run out or
// is about to, the server refuses the old one, and the page carries on.
async function renewalJourney(language) {
  holdRecreated = false;
  const current = async () =>
    decodeURIComponent(
      (await ev(`document.cookie`))
        .split("; ")
        .find((c) => c.startsWith("accessToken="))
        .slice(12),
    );
  const exp = (bearer) =>
    JSON.parse(Buffer.from(bearer.split(".")[1], "base64url").toString()).exp;
  // The page's clock: so many seconds before or after the token runs out.
  const clock = async (bearer, left) =>
    ev(
      `(()=>{window.__realNow??=Date.now;Date.now=()=>${(exp(bearer) - left) * 1000};})()`,
    );
  await click('a[href="/dashboard/commercial"]');
  await until(`document.querySelector('[data-todo]')`);
  await ev(
    `Object.keys(sessionStorage).filter(k=>k.startsWith('bootstrap.staff-hold-review.v1.')).forEach(k=>sessionStorage.removeItem(k))`,
  );
  await click(`[data-case="${C}"]`);
  await until(`document.querySelector('[data-capacity]')`);
  // 1. The token has run out while the case was open. A read from the case
  // renews first; the case is open again and shows what was asked for.
  let before = renewals.length,
    old = await current();
  await clock(old, -5);
  ranOut.add(old);
  await click("[data-load-detail]");
  await until(
    `document.querySelector('[data-detail]')&&document.querySelector('[data-selected]')&&document.querySelector('[data-capacity]')`,
  );
  assert.equal(renewals.length, before + 1);
  assert.equal(await current(), renewals.at(-1));
  assert(
    !(await ev(`!!document.querySelector('[data-commercial] > [role="alert"]')`)),
  );
  assert.equal(records.at(-1).path, "/shop/claims/admin/detail");
  assert.equal(records.at(-1).bearer, renewals.at(-1));
  // 2. A review is sent with 150 seconds left. The renewal comes before the
  // review, so the case stays open and the confirmation is shown.
  await click("[data-hold-row]");
  await until(`document.querySelector('[data-hold-selected]')`);
  await input(
    "[data-hold-assessment]",
    "  Synthetic human assessment covering the entire existing hold.  ",
  );
  await input("[data-hold-date]", "2030-10-10T10:30:00.123456+01:30");
  await click("[data-hold-scope]");
  await click("[data-hold-prepare]");
  await until(`document.querySelector('[data-hold-command]')`);
  before = renewals.length;
  old = await current();
  const posts = holdPosts.length;
  await clock(old, 150);
  ranOut.add(old);
  await click("[data-hold-send]");
  await until(
    `document.querySelector('[data-hold-receipt]')&&document.querySelector('[data-selected]')&&document.querySelector('[data-capacity]')`,
  );
  assert.equal(renewals.length, before + 1);
  assert.equal(holdPosts.length, posts + 1);
  assert.equal(holdPosts.at(-1).authorization, "Bearer " + renewals.at(-1));
  result[language + "Renewal"] = await ev(
    `({receipt:document.querySelector('[data-hold-receipt]').innerText,sent:document.querySelector('[data-hold-command]').innerText,alert:!!document.querySelector('[data-commercial] > [role="alert"]')})`,
  );
  assert(
    result[language + "Renewal"].receipt.includes(
      language === "de"
        ? "Gespeichert. Die nächste Prüfung steht am 10.10.2030 an."
        : "Saved. The next review is due on 10/10/2030.",
    ),
    result[language + "Renewal"].receipt,
  );
  assert(
    !result[language + "Renewal"].sent.includes(
      language === "de" ? "frühere Bestätigung" : "earlier confirmation",
    ),
  );
  assert(!result[language + "Renewal"].alert);
  await ev(`Date.now=window.__realNow`);
  await click('a[href="/dashboard"]');
  await until(`!document.querySelector('[data-commercial]')`);
  passed(
    language +
      ": real renewals: a read from the open case after the token ran out, and a review sent with 150 seconds left",
  );
}
try {
  setApiHandler((req, res) => {
    const expected = expectedDirect[0];
    if (
      expected &&
      req.method === expected.method &&
      req.url === expected.path &&
      req.headers.authorization === expected.authorization
    ) {
      expectedDirect.shift();
      const observation = {
        method: req.method,
        path: req.url,
        status: expected.status,
        headersFlushed: false,
        bodyBytes: 0,
        responseClosed: false,
      };
      direct.push(observation);
      res.on("close", () => {
        observation.responseClosed = true;
      });
      res.writeHead(expected.status, {
        "Content-Type": "text/plain",
        "Content-Length": "1000000",
        "Access-Control-Allow-Origin": "*",
      });
      res.flushHeaders();
      observation.headersFlushed = true;
      // Deliberately leave the body unfinished; the real fetch must not await it.
      return;
    }
    escaped.push({ method: req.method, url: req.url });
    res.writeHead(599);
    res.end("Unexpected non-intercepted fixture request");
  });
  browser = await connectToBrowser(target);
  browser.onEvent((message) => {
    if (message.method === "Fetch.requestPaused")
      intercept(message.params).catch((e) => errors.push(String(e.stack || e)));
    else if (message.method === "Runtime.exceptionThrown")
      errors.push(message.params.exceptionDetails);
  });
  for (const method of ["Page.enable", "Runtime.enable", "Network.enable"])
    await cmd(method);
  await cmd("Fetch.enable", {
    patterns: [{ urlPattern: "*", requestStage: "Request" }],
  });
  await cmd("Browser.setDownloadBehavior", {
    behavior: "allow",
    downloadPath,
    eventsEnabled: true,
  });
  await cmd("Emulation.setDeviceMetricsOverride", {
    width: 1440,
    height: 1000,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cmd("Page.addScriptToEvaluateOnNewDocument", {
    source: `(()=>{const listeners=new Set(),originalAdd=EventTarget.prototype.addEventListener,originalRemove=EventTarget.prototype.removeEventListener;window.__staffProbe={listeners,ids:new Map(),nextId:0,adds:0,removes:0,cookieSignals:0,channels:0};EventTarget.prototype.addEventListener=function(type,fn,...rest){if(this===window.cookieStore&&type==='change'){listeners.add(fn);if(!__staffProbe.ids.has(fn))__staffProbe.ids.set(fn,++__staffProbe.nextId);__staffProbe.adds++;}return originalAdd.call(this,type,fn,...rest)};EventTarget.prototype.removeEventListener=function(type,fn,...rest){if(this===window.cookieStore&&type==='change'){listeners.delete(fn);__staffProbe.removes++;}return originalRemove.call(this,type,fn,...rest)};if(window.cookieStore)originalAdd.call(cookieStore,'change',()=>__staffProbe.cookieSignals++);if(window.BroadcastChannel){const Original=window.BroadcastChannel;window.BroadcastChannel=class extends Original{constructor(name){super(name);if(name.startsWith('nuxt:cookies:')){this.tracked=true;__staffProbe.channels++;}}close(){if(this.tracked){this.tracked=false;__staffProbe.channels--;}super.close();}}}})()`,
  });
  for (const language of ["de", "en-US"]) {
    // Each language starts with the retained record that is due and with
    // tokens the server accepts.
    holdRecreated = false;
    ranOut.clear();
    // Stop the previous page's cookie observers before replacing the test jar.
    await cmd("Page.navigate", { url: "about:blank" });
    await until(`location.href === 'about:blank'`);
    await cmd("Network.clearBrowserCookies");
    await cmd("Network.setCookie", {
      name: "locale",
      value: language,
      url: app,
      path: "/",
    });
    await cmd("Page.navigate", { url: app + "/" });
    await until(`document.querySelector('input[autocomplete="username"]')`);
    await input('input[autocomplete="username"]', "staff@example.invalid");
    await input('input[autocomplete="current-password"]', "synthetic-password");
    await ev(
      `document.querySelector('input[autocomplete="username"]').closest('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))`,
    );
    await until(`document.querySelectorAll('input[type="number"]').length===6`);
    for (let n = 0; n < 6; n++)
      await input(`input[type="number"]:nth-of-type(1)`, "");
    await ev(
      `(()=>{[...document.querySelectorAll('input[type="number"]')].forEach((e,i)=>{e.value=String(i+1);e.dispatchEvent(new Event('input',{bubbles:true}));});})()`,
    );
    await ev(
      `document.querySelector('input[autocomplete="username"]').closest('form').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}))`,
    );
    await until(`location.pathname==='/dashboard'`);
    await until(
      `document.querySelector('[data-commercial-nav]')&&getComputedStyle(document.querySelector('[data-commercial-nav]').closest('aside')).opacity==='1'`,
    );
    // From every page the navigation says how much is waiting.
    await until(
      `document.querySelector('[data-waiting="dashboard-commercial"]')&&document.querySelector('[data-waiting="dashboard-declarations"]')`,
    );
    result[language + "Waiting"] = await ev(
      `Object.fromEntries([...document.querySelectorAll('[data-waiting]')].map(e=>[e.dataset.waiting,e.querySelector('[data-waiting-number]').textContent.trim()+'|'+e.closest('a').innerText.replace(/\\s+/g,' ').trim()]))`,
    );
    // The number is shown, and the link reads it out with what it means.
    for (const [name, label] of [
      [
        "dashboard-commercial",
        language === "de" ? "Kaufmännische Vorgänge" : "Commercial cases",
      ],
      [
        "dashboard-declarations",
        language === "de" ? "Kündigungen" : "Cancellations",
      ],
    ]) {
      const [number, link] = result[language + "Waiting"][name].split("|");
      assert.equal(number, "1");
      assert(link.startsWith(label), link);
      assert(
        link.endsWith(language === "de" ? "1 offen" : "1 waiting"),
        link,
      );
    }
    await panel(language + "-nav-inactive", "[data-commercial-nav]");
    const preMount = await ev(
      `({ids:[...__staffProbe.listeners].map(fn=>__staffProbe.ids.get(fn)),channels:__staffProbe.channels})`,
    );
    await click('a[href="/dashboard/commercial"]');
    await until(`document.querySelector('[data-commercial]')`);
    // Opening the page reads the cases once and says first what is waiting.
    await until(`document.querySelector('[data-todo]')`);
    await delay(150);
    const before = await ev(
      `({listeners:__staffProbe.listeners.size,channels:__staffProbe.channels,adds:__staffProbe.adds,removes:__staffProbe.removes,cookieStore:!!window.cookieStore,ids:[...__staffProbe.listeners].map(fn=>__staffProbe.ids.get(fn))})`,
    );
    assert.equal(
      records.filter(
        (x) => x.path === "/shop/claims/admin/queue" && x.method === "POST",
      ).length,
      (language === "de" ? 0 : ready) + 1,
    );
    result[language + "Opening"] = await ev(
      `({todo:document.querySelector('[data-todo]').dataset.todo,text:document.querySelector('[data-todo]').innerText,cases:[...document.querySelectorAll('[data-case]')].map(e=>e.dataset.case),filter:document.querySelector('[data-filter][aria-pressed="true"]')?.dataset.filter})`,
    );
    assert.equal(result[language + "Opening"].todo, "due");
    assert(
      result[language + "Opening"].text.includes(
        language === "de"
          ? "1 von 2 Fällen wartet auf dich, fällig seit dem 01.09.2026."
          : "1 of 2 cases is waiting for you, due since 09/01/2026.",
      ),
      result[language + "Opening"].text,
    );
    // Only the waiting case is listed at first; the other one is a click away.
    assert.deepEqual(result[language + "Opening"].cases, [C]);
    assert.equal(result[language + "Opening"].filter, "due");
    assert.equal(
      await ev(
        `document.querySelector('[data-case="${C}"]').getAttribute('aria-label')`,
      ),
      language === "de"
        ? "Fall 33000000, Konto besteht noch, 1 Unterlage prüfen, fällig seit 01.09.2026"
        : "Case 33000000, Account still exists, review 1 record, due since 09/01/2026",
    );
    await panel(language + "-nav-active", "[data-commercial-nav]");
    await panel(language + "-queue", "[data-load-queue]");
    await click("[data-load-queue]");
    await until(`document.querySelector('[data-case="${C}"]')`);
    await click(`[data-case="${C}"]`);
    // The amounts of a case are read when it opens.
    await until(`document.querySelector('[data-capacity]')`);
    // Keyboard and screen reader land on the heading of the case.
    assert(await ev(`document.activeElement.matches('[data-case-title]')`));
    await click("[data-load-detail]");
    await click("[data-load-capacity]");
    await until(
      `document.querySelector('[data-detail]')&&document.querySelector('[data-capacity]')`,
    );
    assert(
      await ev(
        `document.querySelector('[data-raw-detail]').textContent.includes('9007199254740993')`,
      ),
    );
    const capacityText = await ev(`document.querySelector('[data-capacity]').innerText`);
    assert(
      capacityText.includes(language === "de" ? "90071992547409,93 EUR" : "90071992547409.93 EUR"),
      language + ": " + capacityText,
    );
    const after = await ev(
      `({listeners:__staffProbe.listeners.size,channels:__staffProbe.channels,adds:__staffProbe.adds,removes:__staffProbe.removes})`,
    );
    assert.equal(after.listeners, before.listeners);
    assert.equal(after.channels, before.channels);
    // Session snapshots now read document.cookie without creating listeners.
    assert.equal(after.adds, before.adds);
    assert.equal(after.adds - before.adds, after.removes - before.removes);
    result[language + "GetterScope"] = { before, after };
    await panel(language + "-capacity", "[data-load-capacity]");
    passed(
      language +
        ": actual password/MFA, navbar, raw bigint and exact nullable capacity",
    );
    await input("[data-document-id]", "10000000");
    await panel(language + "-selector", "[data-document-id]");
    holdNext = "document";
    await click("[data-download]");
    for (let n = 0; !held; n++) {
      assert(n < 1000, "expected intercepted held request");
      await delay(20);
    }
    await panel(language + "-held-download", "[data-download]");
    await input("[data-document-id]", "7");
    await input("[data-document-id]", "10000000");
    const count = (await fs.readdir(downloadPath)).length;
    await fulfill(
      held.requestId,
      "%PDF-1.4\nSYNTHETIC ORIGINAL BYTES\n",
      200,
      "application/pdf",
    );
    held = null;
    await delay(180);
    assert.equal((await fs.readdir(downloadPath)).length, count);
    await click("[data-download]");
    await until(`document.querySelector('[data-downloaded]')`);
    for (
      let i = 0;
      i < 100 &&
      (await fs.readdir(downloadPath)).filter((x) => !x.endsWith(".crdownload"))
        .length <= count;
      i++
    )
      await delay(30);
    assert.equal((await fs.readdir(downloadPath)).length, count + 1);
    await panel(language + "-download", "[data-download]");
    await input("[data-document-kind]", "purchase");
    await input("[data-document-id]", O);
    await input("[data-document-variant]", "confirmation");
    await click("[data-download]");
    await until(`document.querySelector('[data-downloaded]')`);
    passed(
      language +
        ": held selector away/back suppressed; exact PDF and text byte downloads",
    );
    holdNext = "detail";
    await click("[data-load-detail]");
    for (let n = 0; !held; n++) {
      assert(n < 1000, "expected intercepted held request");
      await delay(20);
    }
    // Back to the list, where the other case is one filter away. The focus
    // returns to the row that was open.
    await click("[data-back]");
    await until(`document.activeElement?.dataset.case==="${C}"`);
    await click('[data-filter="all"]');
    await click(`[data-case="${D}"]`);
    await until(`document.querySelector('[data-selected]')`);
    await fulfill(held.requestId, {}, 401);
    held = null;
    await until(`!document.querySelector('[data-selected]')`);
    assert(await ev(`document.cookie.includes('accessToken=')`));
    passed(
      language +
        ": current held401 after case change clears only commercial view",
    );
    await click("[data-load-queue]");
    await until(`document.querySelector('[data-case="${C}"]')`);
    await click(`[data-case="${C}"]`);
    const signals = await ev(`__staffProbe.cookieSignals`);
    assert(
      before.cookieStore,
      "actual CookieStore branch required for this browser control",
    );
    await ev(
      `document.cookie='accessToken='+encodeURIComponent(${JSON.stringify(token("b"))})+'; path=/'`,
    );
    await until(`!document.querySelector('[data-selected]')`);
    assert(await ev(`__staffProbe.cookieSignals>${signals}`));
    await click("[data-load-queue]");
    await until(`document.querySelector('[data-case="${C}"]')`);
    await click(`[data-case="${C}"]`);
    await click("[data-load-detail]");
    await until(`document.querySelector('[data-detail]')`);
    await click("[data-load-capacity]");
    await until(
      `document.querySelector('[data-detail]')&&document.querySelector('[data-capacity]')`,
    );
    await input("[data-document-kind]", "invoice");
    await input("[data-document-id]", "10000000");
    const nativeIndex = direct.length,
      queueBeforeDenial = records.filter(
        (x) => x.path === "/shop/claims/admin/queue" && x.method === "POST",
      ).length;
    directNext = language === "de" ? 401 : 403;
    await click("[data-download]");
    await until(`!document.querySelector('[data-selected]')`, 2000);
    assert.equal(direct.length, nativeIndex + 1);
    assert(direct[nativeIndex].headersFlushed);
    assert.equal(direct[nativeIndex].bodyBytes, 0);
    assert(await ev(`document.cookie.includes('accessToken=')`));
    assert.equal(
      records.filter(
        (x) => x.path === "/shop/claims/admin/queue" && x.method === "POST",
      ).length,
      queueBeforeDenial,
    );
    for (let n = 0; !direct[nativeIndex].responseClosed; n++) {
      assert(n < 100, "owned denial body cancelled");
      await delay(10);
    }
    await fs.writeFile(
      join(run, language + "-denial-headers.png"),
      Buffer.from(
        (await cmd("Page.captureScreenshot", { format: "png" })).data,
        "base64",
      ),
    );
    passed(
      language +
        ": received " +
        direct[nativeIndex].status +
        " clears mounted evidence before unfinished native Fetch body; ordinary cookie retained",
    );
    await click("[data-load-queue]");
    await until(`document.querySelector('[data-case="${C}"]')`);
    await click(`[data-case="${C}"]`);
    const ownedIds = before.ids.filter((id) => !preMount.ids.includes(id));
    assert.equal(ownedIds.length, 1);
    const mounted = await ev(
      `({listeners:__staffProbe.listeners.size,channels:__staffProbe.channels})`,
    );
    await click('a[href="/dashboard"]');
    await until(`!document.querySelector('[data-commercial]')`);
    await delay(150);
    const disposed = await ev(
      `({listeners:__staffProbe.listeners.size,channels:__staffProbe.channels,ids:[...__staffProbe.listeners].map(fn=>__staffProbe.ids.get(fn))})`,
    );
    assert.equal(disposed.channels, mounted.channels - 3);
    assert(ownedIds.every((id) => !disposed.ids.includes(id)));
    result[language + "Disposal"] = {
      preMount,
      ownedIds,
      mounted,
      disposed,
      note: "Returning dashboard auth middleware adds its own useCookie listener; owned identity removal is checked separately from whole-app count.",
    };
    passed(
      language + ": actual CookieStore replacement and page observer cleanup",
    );
    ready = records.filter(
      (x) => x.path === "/shop/claims/admin/queue" && x.method === "POST",
    ).length;
    const saved = join(run, "saved-" + language);
    await fs.mkdir(saved);
    result[language + "Downloads"] = await tree(downloadPath);
    assert.equal(Object.keys(result[language + "Downloads"]).length, 2);
    for (const name of Object.keys(result[language + "Downloads"])) {
      assert(!name.endsWith(".crdownload"));
      await fs.rename(join(downloadPath, name), join(saved, name));
    }
    await holdJourney(language);
    await determinationJourney(language);
    await retentionJourney(language);
    await countsJourney(language);
    await renewalJourney(language);
    ready = records.filter(
      (x) => x.path === "/shop/claims/admin/queue" && x.method === "POST",
    ).length;
  }
  assert.equal(expectedDirect.length, 0);
  assert.equal(direct.length, 2);
  assert.equal(errors.length, 0, JSON.stringify(errors));
  assert.equal(escaped.length, 0, JSON.stringify(escaped));
  result.downloads = {};
  for (const language of ["de", "en-US"]) {
    const saved = join(run, "saved-" + language);
    Object.assign(
      result.downloads,
      Object.fromEntries(
        Object.entries(await tree(saved)).map(([k, v]) => [
          language + "/" + k,
          v,
        ]),
      ),
    );
    for (const name of await fs.readdir(saved)) {
      const text = await fs.readFile(join(saved, name), "utf8");
      assert(
        [
          "%PDF-1.4\nSYNTHETIC ORIGINAL BYTES\n",
          "SYNTHETIC ORIGINAL CONFIRMATION\n",
        ].includes(text),
      );
    }
  }
  result.pass = true;
} catch (error) {
  result.pass = false;
  result.failure = String(error.stack || error);
  try {
    const shot = await cmd("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: false,
    });
    await fs.writeFile(
      join(run, "failure.png"),
      Buffer.from(shot.data, "base64"),
    );
  } catch {}
  throw error;
} finally {
  browser?.close();
  await fs.writeFile(join(run, "results.json"), JSON.stringify(result, null, 2) + "\n");
  report({
    pass: result.pass,
    cases: groups,
    interceptedRecords: records.length,
    directRequests: direct.length,
    panels: panels.length,
    errors: errors.length,
    escaped: escaped.length,
  });
}
