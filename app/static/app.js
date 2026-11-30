/* LCSL League Manager — vanilla JS single-page front end.
   Every panel is backed by a live query; the "SQL" button on a panel shows the exact SQL it ran. */

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const S = { teams: [], byName: {}, byNum: {}, catalog: {}, lab: {}, reqs: null, status: null, cache: {} };

async function api(path, opts) {
  const r = await fetch("/api/" + path, opts);
  const j = await r.json();
  if (!r.ok) throw Object.assign(new Error(j.error || r.statusText), { code: j.code });
  return j;
}
const post = (path, body) => api(path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
async function cached(path) { return S.cache[path] ??= api(path); }
function invalidate() { S.cache = {}; }

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove("show"), 2600);
}

/* ------------------------------------------------------------------ formatting */
const TEAM_COLORS = { 1: "#2457a6", 2: "#b8860b", 3: "#c4502a", 4: "#1b7f8c", 5: "#6a3d9a", 6: "#b3325f", 7: "#4b5563", 8: "#2e7d32" };
function initials(name) {
  const w = name.split(/\s+/).filter((x) => !/^(FC|SC)$/i.test(x));
  return (w.length > 1 ? w[0][0] + w[1][0] : w[0].slice(0, 2)).toUpperCase();
}
function crest(t, lg) {
  const team = typeof t === "object" ? t : S.byName[t] || S.byNum[t];
  if (!team) return "";
  return `<span class="crest${lg ? " lg" : ""}" style="background:${TEAM_COLORS[team.team_num] || "#334155"}" aria-hidden="true">${initials(team.team_name)}</span>`;
}
function teamLink(t) {
  const team = S.byName[t] || S.byNum[t];
  if (!team) return esc(t);
  return `<a class="team" href="#/team/${team.team_num}">${crest(team)}<span>${esc(team.team_name)}</span></a>`;
}
const fmtDate = (d, opts = { weekday: "short", month: "short", day: "numeric" }) =>
  new Date(d + "T12:00:00").toLocaleDateString("en-US", opts);
const fmtTime = (t) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const posChips = (p) => (p || "").split(",").filter(Boolean).map((x) => `<span class="posc ${x}">${x[0].toUpperCase() + x.slice(1, 3)}</span>`).join("");
const reqChip = (r) => `<a class="chip" href="#/requirements/${r}" title="Requirement ${r}">${r}</a>`;
const qChip = (q) => q ? `<a class="chip q" href="#/requirements/${q}" title="Query requirement ${q}">${q}</a>` : "";

/* SQL highlighting */
const KW = "SELECT|FROM|WHERE|JOIN|LEFT|ON|AND|OR|NOT|AS|GROUP|BY|ORDER|HAVING|WITH|UNION|ALL|CASE|WHEN|THEN|ELSE|END|IN|IS|NULL|EXISTS|DESC|ASC|LIMIT|CREATE|REPLACE|VIEW|UPDATE|SET|DELETE|INSERT|INTO|VALUES|START|TRANSACTION|COMMIT|ROLLBACK|OVER|PARTITION|TRUE|FALSE|USE|DISTINCT|BETWEEN|READ|ONLY";
const FN = "COUNT|SUM|RANK|ROW_NUMBER|COALESCE|GROUP_CONCAT|TIMESTAMPDIFF|FIELD|CURDATE|MIN|MAX";
const HL = new RegExp(`(--[^\\n]*)|('[^'\\n]*')|\\b(${KW})\\b|\\b(${FN})\\b(?=\\s*\\()|\\b(\\d+)\\b`, "g");
function hl(sql) {
  return esc(sql).replace(HL, (m, c, s, k, f, n) =>
    c ? `<span class="cm">${c}</span>` : s ? `<span class="str">${s}</span>` : k ? `<span class="kw">${k}</span>` : f ? `<span class="fn">${f}</span>` : `<span class="nm">${n}</span>`);
}

/* ------------------------------------------------------------------ SQL drawer */
const SQLREG = {}; let sqlSeq = 0;
function sqlBtn(spec, label = "SQL") {
  const id = "s" + ++sqlSeq; SQLREG[id] = spec;
  return `<button class="btn sm" data-sql="${id}" title="Show the SQL behind this panel">&lt;/&gt; ${label}</button>`;
}
function openSql(spec) {
  const meta = spec.key ? S.catalog[spec.key] : null;
  $("#drawerChips").innerHTML = meta
    ? `${qChip(meta.qid)}${meta.reqs.map(reqChip).join("")}<span class="chip gray">queries.sql</span>`
    : `<span class="chip gray">${esc(spec.source || "Supporting UI query")}</span>`;
  $("#drawerTitle").textContent = meta ? meta.name : spec.title || "SQL";
  let body = "";
  if (meta) {
    body += `<dl class="kv"><dt>Requirement</dt><dd>${esc(meta.header)}</dd>
      ${meta.kind ? `<dt>Query type</dt><dd>${esc(meta.kind)}</dd>` : ""}
      ${meta.description.length ? `<dt>What it does</dt><dd>${meta.description.map(esc).join("<br>")}</dd>` : ""}</dl>`;
    body += `<pre class="sql">${hl(meta.sql)}</pre>`;
    body += `<div class="muted small">Loaded verbatim from <span class="mono">queries.sql</span> when the server starts, so the app and the submitted file can never drift apart.</div>`;
    if (meta.sql && !/^START/m.test(meta.sql) && !/^CREATE/m.test(meta.sql)) body += `<div><button class="btn sm" id="drawerRun">Open in SQL Console →</button></div>`;
  } else {
    if (spec.note) body += `<div class="callout info">${spec.note}</div>`;
    body += `<pre class="sql">${hl(spec.sql)}</pre>`;
  }
  $("#drawerBody").innerHTML = body;
  $("#drawer").classList.add("open"); $("#drawerBg").classList.add("open");
  const run = $("#drawerRun");
  if (run) run.onclick = () => { S.consoleSql = meta.sql.replace(/^--.*\n/gm, "").trim(); closeSql(); location.hash = "#/console"; };
}
function closeSql() { $("#drawer").classList.remove("open"); $("#drawerBg").classList.remove("open"); }
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-sql]");
  if (b) { e.preventDefault(); openSql(SQLREG[b.dataset.sql]); }
});
$("#drawerClose").onclick = closeSql; $("#drawerBg").onclick = closeSql;

/* ------------------------------------------------------------------ building blocks */
function card({ title, note, chips = [], sql, actions = "", body, flush, id, cls = "" }) {
  return `<section class="card ${cls}" ${id ? `id="${id}"` : ""}>
    <div class="card-h"><h3>${title}</h3>${chips.join("")}${actions}${sql ? sqlBtn(sql) : ""}${note ? `<div class="note">${note}</div>` : ""}</div>
    <div class="card-b${flush ? " flush" : ""}">${body}</div></section>`;
}
function setHead(title, subtitle = "", chips = []) {
  $("#title").textContent = title; $("#subtitle").innerHTML = subtitle; $("#pagechips").innerHTML = chips.join("");
  document.title = `${title} · LCSL League Manager`;
}
function dataTable(cols, rows, opts = {}) {
  if (!rows.length) return `<div class="empty">${opts.empty || "No rows"}</div>`;
  return `<div class="${opts.scroll ? "scroll" : ""}"><table class="t"><thead><tr>${cols.map((c) => `<th class="${c.cls || ""}">${c.label ?? c.key}</th>`).join("")}</tr></thead>
    <tbody>${rows.map((r, i) => `<tr class="${opts.rowClass ? opts.rowClass(r) : ""}" ${opts.rowAttr ? opts.rowAttr(r) : ""}>${cols.map((c) => `<td class="${c.cls || ""}">${c.fmt ? c.fmt(r[c.key], r, i) : esc(r[c.key])}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
}
function bars(items, { max, threshold, fmt = (v) => v } = {}) {
  const m = max || Math.max(...items.map((i) => i.value), 1);
  return `<div class="bars">${items.map((i) => `<div class="bar-row ${i.muted ? "muted" : ""}" title="${esc(i.label)}: ${i.value}${i.tip ? " · " + esc(i.tip) : ""}">
      <div class="lab">${i.labelHtml || esc(i.label)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${(i.value / m) * 100}%"></div>${threshold ? `<div class="threshold" style="left:${(threshold / m) * 100}%" title="Threshold ${threshold}"></div>` : ""}</div>
      <div class="val">${fmt(i.value)}</div></div>`).join("")}</div>`;
}
function groupBy(arr, f) { const m = new Map(); arr.forEach((x) => { const k = f(x); if (!m.has(k)) m.set(k, []); m.get(k).push(x); }); return m; }

function fixture(m, { click = true, showVenue = true, extra = "" } = {}) {
  const played = m.home_goals != null && m.status !== "scheduled";
  const mid = played ? `<span class="score">${m.home_goals} – ${m.away_goals}</span>` : m.status === "postponed" ? `<span class="chip amber">Postponed</span>` : `<span class="ko">${fmtTime(m.kickoff_time)}</span>`;
  return `<div class="fixture ${click ? "click" : ""}" ${click ? `data-match="${m.match_num}"` : ""}>
    <div class="home">${teamLink(m.home_team)}</div><div class="mid">${mid}</div><div class="away">${teamLink(m.away_team)}</div>
    <div class="meta"><span>Match ${m.match_num}</span>${showVenue && m.venue_name ? `<span>· ${esc(m.venue_name)}</span>` : ""}${played && m.kickoff_time ? `<span>· ${fmtTime(m.kickoff_time)}</span>` : ""}${extra}</div></div>`;
}
document.addEventListener("click", (e) => {
  if (e.target.closest("a, button, input, select")) return;
  const h = e.target.closest("[data-href]");
  if (h) { location.hash = h.dataset.href; return; }
  const f = e.target.closest("[data-match]");
  if (f) openMatch(+f.dataset.match);
});

/* form guide (last five results) computed from the match list */
function formGuide(matches) {
  const res = {};
  matches.filter((m) => m.status === "played").forEach((m) => {
    const h = m.home_goals > m.away_goals ? "W" : m.home_goals < m.away_goals ? "L" : "D";
    const a = h === "W" ? "L" : h === "L" ? "W" : "D";
    (res[m.home_team] ||= []).push(h); (res[m.away_team] ||= []).push(a);
  });
  return (team) => `<span class="form" title="Last five results, oldest to newest">${(res[team] || []).slice(-5).map((x) => `<i class="${x}">${x}</i>`).join("")}</span>`;
}

/* ------------------------------------------------------------------ match centre */
async function openMatch(num) {
  const bg = $("#modalBg"); bg.classList.add("open");
  $("#modal").innerHTML = `<div class="loading">Loading match ${num}…</div>`;
  const d = await api("match/" + num);
  const m = d.match, played = m.status === "played";
  const goals = d.goals.rows.map((g) => {
    const home = g.credited_team_num === m.home_team_num;
    const who = `<b>${esc(g.scorer_first)} ${esc(g.scorer_last)}</b>${g.is_own_goal ? ` <span class="chip red" title="Own goal: credited to the opposing team (R7)">OG</span>` : ""}
      ${g.assist_first ? `<div class="assist">assist ${esc(g.assist_first)} ${esc(g.assist_last)}</div>` : ""}`;
    return `<div class="tl-row"><div class="h">${home ? who : ""}</div><div class="min">${g.minute}'</div><div>${home ? "" : who}</div></div>`;
  }).join("") || `<div class="empty">${played ? "No goals — a 0–0 draw has no goal rows (R13 partial participation)." : "Not played yet."}</div>`;
  const side = (teamNum) => {
    const ps = d.lineup.rows.filter((p) => p.team_num === teamNum);
    const row = (p) => `<div class="pl"><span class="j">${p.jersey_num}</span><span>${esc(p.first_name)} ${esc(p.last_name)}</span><span class="muted r num">${p.minutes_played}'</span></div>`;
    if (!ps.length) return `<div class="muted small">No appearances recorded.</div>`;
    return `<h4>Starters (${ps.filter((p) => p.is_starter).length})</h4>${ps.filter((p) => p.is_starter).map(row).join("")}
            <h4>Substitutes (${ps.filter((p) => !p.is_starter).length})</h4>${ps.filter((p) => !p.is_starter).map(row).join("") || `<div class="muted small">None used</div>`}`;
  };
  const og = d.goals.rows.filter((g) => g.is_own_goal).length;
  $("#modal").innerHTML = `
    <div class="scoreboard">
      <div class="side-t">${crest(m.home_team_num, true)}${esc(m.home_team)}<span class="chip gray">Home</span></div>
      <div class="big">${played ? `${m.home_goals} – ${m.away_goals}` : m.status === "postponed" ? "P–P" : fmtTime(m.kickoff_time)}</div>
      <div class="side-t">${crest(m.away_team_num, true)}${esc(m.away_team)}<span class="chip gray">Away</span></div>
      <div class="info">Match ${m.match_num} · ${fmtDate(m.match_date, { weekday: "long", month: "long", day: "numeric", year: "numeric" })} · ${fmtTime(m.kickoff_time)} · ${esc(m.venue_name)}, ${esc(m.street)}, ${esc(m.city)} ${esc(m.zip_code)} · <b style="color:#fff;text-transform:capitalize">${m.status}</b></div>
    </div>
    <div style="padding:20px 24px;display:flex;flex-direction:column;gap:18px">
      ${played ? `<div class="callout info">The score is <b>not stored</b>. It is counted from goal rows by the <span class="mono">goal_credit</span> → <span class="mono">match_score</span> views${og ? `; ${og} own goal${og > 1 ? "s are" : " is"} credited to the opposing team (R7)` : ""}.</div>` : ""}
      <div class="grid g2">
        ${card({ title: "Goals", chips: [reqChip("R7"), reqChip("R13"), reqChip("R14")], sql: { title: "Goals in this match", sql: d.sql.goals, note: "Reads the <b>goal_credit</b> view so own goals land on the right side." }, body: `<div class="timeline">${goals}</div>` })}
        ${card({ title: "Match officials", chips: [reqChip("R12")], sql: { title: "Referees for this match", sql: d.sql.referees }, body: d.referees.rows.map((r) => `<div class="row" style="justify-content:space-between;padding:6px 0;border-bottom:1px dashed var(--line-2)"><span>${esc(r.first_name)} ${esc(r.last_name)} <span class="muted small">· cert ${r.cert_level}</span></span><span class="chip ${r.role === "center" ? "q" : "gray"}">${r.role}</span></div>`).join("") + `<div class="muted small" style="margin-top:8px">1–3 referees, exactly one center — enforced by the <span class="mono">check_match_referees</span> trigger.</div>` })}
      </div>
      ${card({ title: "Appearances", chips: [reqChip("R11")], note: "Each row of <span class='mono'>plays</span> records whether the player started and their minutes — attributes of the relationship, not of the player.", sql: { title: "Line-ups", sql: d.sql.lineup }, body: `<div class="grid g2 lineup"><div><b>${esc(m.home_team)}</b>${side(m.home_team_num)}</div><div><b>${esc(m.away_team)}</b>${side(m.away_team_num)}</div></div>` })}
      <div class="row" style="justify-content:flex-end">${m.status === "scheduled" ? `<a class="btn navy" href="#/operations?match=${m.match_num}" onclick="closeMatch()">Relocate this match (Q11) →</a>` : ""}<button class="btn" onclick="closeMatch()">Close</button></div>
    </div>`;
}
function closeMatch() { $("#modalBg").classList.remove("open"); }
$("#modalBg").addEventListener("click", (e) => { if (e.target.id === "modalBg") closeMatch(); });

/* ================================================================== PAGES */
const R = {};

const PITCH_SVG = `<svg class="lines" viewBox="0 0 1000 300" preserveAspectRatio="xMidYMid slice" fill="none" stroke="#eeeadd" stroke-width="3"><rect x="10" y="10" width="980" height="280"/><line x1="500" y1="10" x2="500" y2="290"/><circle cx="500" cy="150" r="70"/><circle cx="500" cy="150" r="4" fill="#eeeadd"/><rect x="10" y="70" width="120" height="160"/><rect x="10" y="115" width="45" height="70"/><rect x="870" y="70" width="120" height="160"/><rect x="945" y="115" width="45" height="70"/></svg>`;

/* a filter bar whose inputs keep focus: only the list below it re-renders */
function liveFilter(v, { bar, list, draw, bind }) {
  v.innerHTML = `${bar}<div id="liveList" style="margin-top:18px">${list ?? ""}</div>`;
  const redraw = () => { $("#liveList").innerHTML = draw(); };
  bind(redraw); redraw();
}
const matchesText = (q, ...fields) => !q || fields.join(" ").toLowerCase().includes(q.toLowerCase());

R[""] = async (v) => {
  setHead("Matchday", "Lakeshore Community Soccer League · 2026 season", []);
  const [st, q3, q1, q2, q6] = await Promise.all([api("status"), cached("q/league_table"), cached("q/upcoming_matches"), cached("q/final_match_scores"), cached("q/team_top_scorers")]);
  S.status = st;
  const c = st.counts, lead = q3.rows[0];
  const nextDate = q1.rows[0]?.match_date;
  const next = q1.rows.filter((r) => r.match_date === nextDate);
  const lastDate = q2.rows.at(-1)?.match_date;
  const last = q2.rows.filter((r) => r.match_date === lastDate);
  const unused = (await cached("q/unused_venues")).rows.length;
  const scorers = [...q6.rows].sort((a, b) => b.goals - a.goals || a.last_name.localeCompare(b.last_name)).slice(0, 6);
  const tile = (href, k, val, s) => `<a class="tile" href="${href}"><div class="k">${k}</div><div class="v">${val}</div><div class="s">${s}</div></a>`;
  v.innerHTML = `
  <div class="hero">${PITCH_SVG}
    <div><div class="kicker">Week ${Math.ceil(q2.rows.length / 4)} · the season so far</div>
      <h2>Eight clubs, one source of truth.</h2>
      <p>Every roster, fixture, referee, goal and minute played lives in one MySQL database. The table and the scores below are worked out from the goals each time you load the page, so they can’t disagree with each other.</p></div>
    <div class="leader"><div class="k">Top of the table</div><div class="v">${crest(lead.team_name, true)}${esc(lead.team_name)}</div>
      <div class="s">${lead.points} pts · ${lead.wins}W ${lead.draws}D ${lead.losses}L · GD ${lead.goal_difference > 0 ? "+" : ""}${lead.goal_difference}</div>
      <div class="s" style="margin-top:10px">Next up: <b style="color:#fff">${fmtDate(nextDate)}</b>, ${next.length} games</div></div>
  </div>
  <div class="tiles">
    ${tile("#/teams", "Teams", c.team, "everyone plays everyone twice")}
    ${tile("#/players", "Players", c.player, `${c.player_position} positions on file`)}
    ${tile("#/schedule", "Matches", c.matches, `${st.status.played || 0} played · ${st.status.scheduled || 0} to go · ${st.status.postponed || 0} postponed`)}
    ${tile("#/results", "Goals", c.goal, `${st.assisted} assisted · ${st.own_goals} own goals`)}
    ${tile("#/officials", "Referees", c.referee, `${c.match_referee} assignments`)}
    ${tile("#/venues", "Venues", c.venue, unused ? `${unused} not used yet` : "all in use")}
  </div>
  <div class="grid g-7-5" style="align-items:start">
    ${card({ title: "League table", chips: [qChip("Q3")], sql: { key: "league_table" }, actions: `<a class="btn sm ghost" href="#/standings">Full table</a>`, flush: true,
      body: dataTable([
        { key: "pos", label: "#", fmt: (_, r, i) => `<span class="pos ${i === 0 ? "p1" : ""}">${i + 1}</span>` },
        { key: "team_name", label: "Team", fmt: teamLink },
        { key: "played", label: "P", cls: "r" }, { key: "wins", label: "W", cls: "r" }, { key: "draws", label: "D", cls: "r" }, { key: "losses", label: "L", cls: "r" },
        { key: "goal_difference", label: "GD", cls: "r", fmt: (x) => (x > 0 ? "+" : "") + x },
        { key: "points", label: "Pts", cls: "r strong" }], q3.rows) })}
    <div class="stack">
      ${card({ title: `Next up · ${fmtDate(nextDate)}`, chips: [qChip("Q1")], sql: { key: "upcoming_matches" }, flush: true, body: next.map((m) => fixture(m)).join("") })}
      ${card({ title: "Golden boot", chips: [qChip("Q6")], note: "Own goals don’t count toward a player’s total.", sql: { key: "team_top_scorers" }, flush: true,
        body: dataTable([{ key: "n", label: "", fmt: (_, r, i) => `<span class="pos ${i === 0 ? "p1" : ""}">${i + 1}</span>` },
          { key: "last_name", label: "Player", fmt: (_, r) => `<b>${esc(r.first_name)} ${esc(r.last_name)}</b>` },
          { key: "team_name", label: "Team", fmt: (t) => `<span class="row" style="gap:6px;flex-wrap:nowrap">${crest(t)}<span class="small">${esc(t)}</span></span>` },
          { key: "goals", label: "Goals", cls: "r strong" }], scorers) })}
    </div>
  </div>
  <div style="margin-top:22px">${card({ title: `Last weekend · ${fmtDate(lastDate)}`, chips: [qChip("Q2")], sql: { key: "final_match_scores" }, flush: true, actions: `<a class="btn sm ghost" href="#/results">All results</a>`,
    body: `<div class="grid g2" style="gap:0">${last.map((m) => fixture(m, { showVenue: false })).join("")}</div>` })}</div>`;
};

R.schedule = async (v) => {
  setHead("Schedule", "What’s coming up, soonest first", [qChip("Q1"), reqChip("R5"), reqChip("R9"), reqChip("R10")]);
  const [q1, all, ven] = await Promise.all([cached("q/upcoming_matches"), cached("matches"), cached("venues")]);
  const postponed = all.rows.filter((m) => m.status === "postponed");
  const f = S.sf ||= { q: "", venue: "" };
  const bar = `<div class="filters"><span class="lbl">Find</span>
    <div class="searchbox"><input class="in" id="fq" placeholder="Team name…" value="${esc(f.q)}"></div>
    <select class="in" id="fv"><option value="">Any venue</option>${ven.rows.map((x) => `<option ${x.venue_name === f.venue ? "selected" : ""}>${esc(x.venue_name)}</option>`).join("")}</select>
    <span class="count" id="fc"></span></div>`;
  liveFilter(v, { bar,
    draw: () => {
      const rows = q1.rows.filter((m) => matchesText(f.q, m.home_team, m.away_team) && (!f.venue || m.venue_name === f.venue));
      $("#fc").textContent = `${rows.length} of ${q1.rows.length} upcoming matches`;
      const days = groupBy(rows, (r) => r.match_date);
      return `<div class="grid g-7-5" style="align-items:start"><div class="stack">
      ${card({ title: "Upcoming matches", chips: [qChip("Q1")], note: "Click a fixture for the match page, or use Move to send it to another field.", sql: { key: "upcoming_matches" }, flush: true,
        body: [...days].map(([d, ms]) => `<div class="dayhead"><span>${fmtDate(d, { weekday: "long", month: "long", day: "numeric" })}</span><span>${ms.length} game${ms.length > 1 ? "s" : ""}</span></div>` +
          ms.map((m) => fixture(m, { extra: `<a class="chip q" href="#/operations?match=${m.match_num}" title="Move to another venue (Q11)">Move</a>` })).join("")).join("") || `<div class="empty">No upcoming matches match that search.</div>` })}
      </div><div class="stack">
      ${card({ title: "Postponed", chips: [reqChip("R5")], note: "Postponed games stay out of the upcoming list and out of the standings.", flush: true,
        body: postponed.map((m) => fixture(m)).join("") || `<div class="empty">None</div>` })}
      ${card({ title: "House rules for the fixture list", body: `<div class="stack" style="gap:10px;font-size:.88rem">
        <div>${reqChip("R9")} Nobody plays themselves: <span class="mono">CHECK (home_team_num &lt;&gt; away_team_num)</span></div>
        <div>${reqChip("R9")} Each pairing happens once per home side: <span class="mono">UNIQUE (home, away)</span>, which is why there are exactly 8 × 7 = <b>56</b> games</div>
        <div>${reqChip("R10")} No field gets double-booked: <span class="mono">UNIQUE (venue, date, kickoff)</span></div>
        <div>${reqChip("R5")} A match is scheduled, played or postponed, and starts out scheduled</div>
        <a class="btn sm" href="#/lab" style="align-self:flex-start">Try breaking them in the Integrity Lab</a></div>` })}
      </div></div>`;
    },
    bind: (redraw) => { $("#fq").oninput = (e) => { f.q = e.target.value; redraw(); }; $("#fv").onchange = (e) => { f.venue = e.target.value; redraw(); }; },
  });
};

R.results = async (v, _, params) => {
  setHead("Results", "Every final score, counted from the goals", [qChip("Q2"), reqChip("R7"), reqChip("R13")]);
  const q2 = await cached("q/final_match_scores");
  const f = S.rf ||= { q: "", outcome: "" };
  const bar = `<div class="filters"><span class="lbl">Find</span>
    <div class="searchbox"><input class="in" id="fq" placeholder="Team, or “lions v rovers”…" value="${esc(f.q)}" style="width:260px"></div>
    <select class="in" id="fo"><option value="">Any result</option>${[["home", "Home wins"], ["away", "Away wins"], ["draw", "Draws"], ["goals", "4+ goals"]].map(([k, l]) => `<option value="${k}" ${k === f.outcome ? "selected" : ""}>${l}</option>`).join("")}</select>
    ${sqlBtn({ key: "goal_credit" }, "goal_credit view")}${sqlBtn({ key: "match_score" }, "match_score view")}
    <span class="count" id="fc"></span></div>`;
  liveFilter(v, { bar,
    draw: () => {
      const [a, b] = f.q.split(/\s+(?:vs?\.?|v|-)\s+/i);
      const rows = q2.rows.filter((m) => (b ? (matchesText(a, m.home_team) && matchesText(b, m.away_team)) || (matchesText(b, m.home_team) && matchesText(a, m.away_team)) : matchesText(f.q, m.home_team, m.away_team))
        && (!f.outcome || (f.outcome === "home" && m.home_goals > m.away_goals) || (f.outcome === "away" && m.home_goals < m.away_goals) || (f.outcome === "draw" && m.home_goals === m.away_goals) || (f.outcome === "goals" && m.home_goals + m.away_goals >= 4)));
      $("#fc").textContent = `${rows.length} of ${q2.rows.length} played matches`;
      const days = [...groupBy(rows, (r) => r.match_date)].reverse();
      return `<div class="stack">
      <div class="callout info">We never type a score in. <span class="mono">goal_credit</span> decides which side each goal counts for (an own goal goes to the other team), and <span class="mono">match_score</span> adds them up, including 0–0 games that have no goal rows at all. Match 7 is a good one to open: two own goals.</div>
      ${card({ title: "Final scores", chips: [qChip("Q2")], sql: { key: "final_match_scores" }, flush: true,
        body: days.map(([d, ms]) => `<div class="dayhead"><span>${fmtDate(d, { weekday: "long", month: "long", day: "numeric" })}</span><span>Week ${(q2.rows.findIndex((r) => r.match_date === d) / 4 + 1) | 0}</span></div><div class="grid g2" style="gap:0">${ms.map((m) => fixture({ ...m, status: "played" }, { showVenue: false })).join("")}</div>`).join("") || `<div class="empty">No results match that search.</div>` })}
      </div>`;
    },
    bind: (redraw) => { $("#fq").oninput = (e) => { f.q = e.target.value; redraw(); }; $("#fo").onchange = (e) => { f.outcome = e.target.value; redraw(); }; },
  });
  if (params.get("m")) openMatch(+params.get("m"));
};

R.standings = async (v) => {
  setHead("Standings", "Three points for a win, one for a draw", [qChip("Q3"), qChip("Q4")]);
  const [q3, q4, all] = await Promise.all([cached("q/league_table"), cached("q/team_goal_totals"), cached("matches")]);
  const form = formGuide(all.rows);
  const inQ4 = new Set(q4.rows.map((r) => r.team_name));
  const goalItems = q3.rows.map((r) => ({ label: r.team_name, labelHtml: `<span class="row" style="gap:6px;flex-wrap:nowrap">${crest(r.team_name)}${esc(r.team_name)}</span>`, value: (q4.rows.find((x) => x.team_name === r.team_name) || {}).goals ?? r.goals_for, muted: !inQ4.has(r.team_name), tip: inQ4.has(r.team_name) ? "returned by Q4" : "under 10, so Q4 leaves it out" })).sort((a, b) => b.value - a.value);
  const excluded = q3.rows.filter((r) => !inQ4.has(r.team_name));
  const pp = all.rows.filter((m) => m.status === "postponed");
  v.innerHTML = `<div class="grid g-7-5" style="align-items:start">
    ${card({ title: "League table", chips: [qChip("Q3")], note: "A CTE splits every played match into two rows, one per team, then adds them up. Ties go to goal difference, then alphabetical order.", sql: { key: "league_table" }, flush: true,
      body: dataTable([
        { key: "pos", label: "#", fmt: (_, r, i) => `<span class="pos ${i === 0 ? "p1" : ""}">${i + 1}</span>` },
        { key: "team_name", label: "Team", fmt: teamLink },
        { key: "played", label: "P", cls: "r" }, { key: "wins", label: "W", cls: "r" }, { key: "draws", label: "D", cls: "r" }, { key: "losses", label: "L", cls: "r" },
        { key: "goals_for", label: "GF", cls: "r" }, { key: "goals_against", label: "GA", cls: "r" },
        { key: "goal_difference", label: "GD", cls: "r", fmt: (x) => (x > 0 ? "+" : "") + x },
        { key: "points", label: "Pts", cls: "r strong" },
        { key: "f", label: "Last 5", fmt: (_, r) => form(r.team_name) }], q3.rows) })}
    ${card({ title: "Who has 10+ goals?", chips: [qChip("Q4")], note: `GROUP BY with HAVING COUNT(*) >= 10. The red dashed line is 10; grey bars are teams the query leaves out${excluded.length ? ` (${excluded.map((r) => esc(r.team_name)).join(", ")})` : ""}.`, sql: { key: "team_goal_totals" },
      body: bars(goalItems, { threshold: 10 }) + (pp.length ? `<div class="muted small" style="margin-top:12px">${pp.map((m) => `${esc(m.home_team)} and ${esc(m.away_team)} are a game behind because match ${m.match_num} was postponed.`).join(" ")}</div>` : "") })}
  </div>`;
};

R.teams = async (v) => {
  setHead("Teams", "Eight clubs, about fourteen players each", [reqChip("R1"), reqChip("R8")]);
  const [teams, q3] = await Promise.all([cached("teams"), cached("q/league_table")]);
  const pos = Object.fromEntries(q3.rows.map((r, i) => [r.team_name, { ...r, pos: i + 1 }]));
  const f = S.tf ||= { q: "", sort: "pos" };
  const bar = `<div class="filters"><span class="lbl">Find</span>
    <div class="searchbox"><input class="in" id="fq" placeholder="Club or neighborhood…" value="${esc(f.q)}"></div>
    <select class="in" id="fs">${[["pos", "Sort: league position"], ["name", "Sort: name"], ["joined", "Sort: year joined"], ["gf", "Sort: goals scored"]].map(([k, l]) => `<option value="${k}" ${k === f.sort ? "selected" : ""}>${l}</option>`).join("")}</select>
    <span class="count" id="fc"></span></div>`;
  liveFilter(v, { bar,
    draw: () => {
      let rows = teams.rows.filter((t) => matchesText(f.q, t.team_name, t.neighborhood));
      const by = { pos: (a, b) => (pos[a.team_name]?.pos ?? 99) - (pos[b.team_name]?.pos ?? 99), name: (a, b) => a.team_name.localeCompare(b.team_name), joined: (a, b) => a.year_joined - b.year_joined, gf: (a, b) => (pos[b.team_name]?.goals_for ?? 0) - (pos[a.team_name]?.goals_for ?? 0) };
      rows = [...rows].sort(by[f.sort]);
      $("#fc").textContent = `${rows.length} of ${teams.rows.length} teams`;
      return `<div class="grid g4">${rows.map((t) => {
        const s = pos[t.team_name] || {};
        return `<a class="card team-card" href="#/team/${t.team_num}"><div class="kit" style="background:${TEAM_COLORS[t.team_num]}"></div><div class="top">${crest(t, true)}<div><div class="nm">${esc(t.team_name)}</div><div class="muted small">${esc(t.neighborhood)} · since ${t.year_joined}</div></div></div>
          <div class="stats"><div><b>${s.pos ?? "–"}</b><span>Place</span></div><div><b>${s.points ?? 0}</b><span>Points</span></div><div><b>${t.players}</b><span>Squad</span></div></div></a>`;
      }).join("") || `<div class="empty">No team matches “${esc(f.q)}”.</div>`}</div>
      <div style="margin-top:22px">${card({ title: "How a team is stored", chips: [reqChip("R1"), reqChip("R8")], body: `<div class="grid g3 small" style="gap:16px">
        <div><b>team_num</b> is the key and <b>team_name</b> is unique. The commissioner hands out the numbers, and no two clubs share a name.</div>
        <div>Every player belongs to exactly one team (<span class="mono">player.team_num NOT NULL</span> plus a foreign key). A brand-new team can exist before anyone signs.</div>
        <div>Deleting a team takes its players and their positions with it (CASCADE). The Operations page lets you try it safely.</div></div>` })}</div>`;
    },
    bind: (redraw) => { $("#fq").oninput = (e) => { f.q = e.target.value; redraw(); }; $("#fs").onchange = (e) => { f.sort = e.target.value; redraw(); }; },
  });
};

R.team = async (v, num) => {
  const d = await api("team/" + num);
  const t = d.team, s = d.standing || {};
  setHead(t.team_name, `${esc(t.neighborhood)} · joined ${t.year_joined} · <a href="#/teams">all teams</a>`, [reqChip("R1"), reqChip("R8"), qChip("Q6"), qChip("Q7")]);
  const rank = Object.fromEntries(d.q6.rows.map((r) => [r.first_name + " " + r.last_name, r.rank_in_team]));
  const all = d.matches.rows;
  v.innerHTML = `
  <div class="hero" style="grid-template-columns:auto 1fr auto">${PITCH_SVG}
    <span class="crest lg" style="width:84px;height:92px;font-size:1.9rem;background:${TEAM_COLORS[t.team_num]}">${initials(t.team_name)}</span>
    <div><div class="kicker">${esc(t.neighborhood)} · team #${t.team_num}</div><h2>${esc(t.team_name)}</h2><p style="margin-top:6px">${d.roster.rows.length} players on the books since ${t.year_joined}.</p></div>
    <div class="leader" style="min-width:260px"><div class="k">League position</div><div class="v">${d.position ?? "–"}<span style="font-size:1rem;color:#cfdbd1">of ${S.teams.length}</span></div>
      <div class="s">${s.points ?? 0} pts · ${s.wins ?? 0}W ${s.draws ?? 0}D ${s.losses ?? 0}L · scored ${s.goals_for ?? 0}, let in ${s.goals_against ?? 0}</div></div>
  </div>
  <div class="grid g-7-5" style="align-items:start">
    ${card({ title: "Squad", chips: [reqChip("R2"), reqChip("R3"), qChip("Q6")], note: "Jersey numbers are unique within the team. Everyone has one to three positions. Rank comes from Q6’s RANK() OVER (PARTITION BY team). Click a player for their page.", sql: { title: "Squad", sql: d.sql.roster, note: "The page’s own query. The Rank column comes from Q6." }, flush: true,
      body: dataTable([
        { key: "jersey_num", label: "#", cls: "r", fmt: (x) => `<b>${x}</b>` },
        { key: "last_name", label: "Player", fmt: (_, r) => `${esc(r.first_name)} <b>${esc(r.last_name)}</b>` },
        { key: "positions", label: "Plays", fmt: posChips },
        { key: "age", label: "Age", cls: "r" }, { key: "apps", label: "Apps", cls: "r" }, { key: "minutes", label: "Min", cls: "r" },
        { key: "goals", label: "G", cls: "r strong" }, { key: "assists", label: "A", cls: "r" },
        { key: "rank", label: "Rank", cls: "r", fmt: (_, r) => `<span class="pos ${rank[r.first_name + " " + r.last_name] === 1 ? "p1" : ""}">${rank[r.first_name + " " + r.last_name] ?? ""}</span>` }],
        d.roster.rows, { rowClass: () => "click", rowAttr: (r) => `data-href="#/player/${r.player_num}"` }) })}
    <div class="stack">
      ${card({ title: "Last two games", chips: [qChip("Q7")], note: "ROW_NUMBER() per team, newest first, keeping the top two. Home or away doesn’t matter.", sql: { key: "recent_team_matches" }, flush: true,
        body: d.q7.rows.map((r) => { const m = all.find((x) => x.match_num === r.match_num); return fixture({ ...m }, { extra: `<span class="chip gray">${r.side}</span>` }); }).join("") || `<div class="empty">Hasn’t played yet</div>` })}
      ${card({ title: "Top scorers", chips: [qChip("Q6")], sql: { key: "team_top_scorers" },
        body: bars(d.q6.rows.filter((r) => r.goals > 0).slice(0, 6).map((r) => ({ label: `${r.first_name} ${r.last_name}`, value: r.goals, tip: `rank ${r.rank_in_team}` }))) || `<div class="empty">No goals yet</div>` })}
      ${card({ title: "Full fixture list", chips: [reqChip("R9")], note: `${all.length} games: home and away against each of the other seven.`, flush: true,
        body: `<div class="scroll" style="max-height:360px">${all.map((m) => fixture(m, { showVenue: false, extra: `<span>· ${fmtDate(m.match_date)}</span>` })).join("")}</div>` })}
    </div>
  </div>`;
};

R.players = async (v) => {
  setHead("Players", "Everyone registered this season", [reqChip("R2"), reqChip("R3"), reqChip("R11"), qChip("Q8")]);
  const tab = S.playerTab || "all";
  const [pl, q8, stats] = await Promise.all([cached("players"), cached("q/players_without_goals"), cached("q/player_match_statistics")]);
  const f = S.pf ||= { q: "", team: "", pos: "", ageMin: "", sort: "goals", dir: -1 };
  const tabs = `<div class="tabs" id="ptabs">${[["all", "Everyone"], ["q8", `Still waiting to score · Q8 (${q8.rows.length})`], ["stats", `5+ games played (${stats.rows.length})`]].map(([k, l]) => `<button data-t="${k}" class="${tab === k ? "on" : ""}">${l}</button>`).join("")}</div>`;
  const bar = `<div class="filters"><span class="lbl">Find</span>
    <div class="searchbox"><input class="in" id="pq" placeholder="Name or shirt number…" value="${esc(f.q)}"></div>
    <select class="in" id="pteam"><option value="">All teams</option>${S.teams.map((t) => `<option ${t.team_name === f.team ? "selected" : ""}>${esc(t.team_name)}</option>`).join("")}</select>
    <select class="in" id="ppos"><option value="">Any position</option>${["goalkeeper", "defender", "midfielder", "forward"].map((p) => `<option ${p === f.pos ? "selected" : ""}>${p}</option>`).join("")}</select>
    <button class="btn sm" id="pclear">Clear</button><span class="count" id="fc"></span></div>`;
  const pass = (r) => (!f.q || matchesText(f.q, r.first_name + " " + r.last_name) || String(r.jersey_num) === f.q.replace("#", "") || String(r.player_num) === f.q) && (!f.team || r.team_name === f.team) && (!f.pos || (r.positions || "").includes(f.pos));
  const byNum = Object.fromEntries(pl.rows.map((r) => [r.player_num, r]));
  const rowLink = { rowClass: () => "click", rowAttr: (r) => `data-href="#/player/${r.player_num}"`, scroll: true };
  v.innerHTML = `<div class="stack"><div class="row">${tabs}</div>${bar}<div id="ptable"></div></div>`;
  const draw = () => {
    let body, total;
    if (tab === "all") {
      let rows = pl.rows.filter(pass); total = pl.rows.length;
      rows = [...rows].sort((a, b) => { const x = a[f.sort], y = b[f.sort]; return (typeof x === "number" ? x - y : String(x).localeCompare(String(y))) * f.dir; });
      const th = (k, l, cls = "") => ({ key: k, label: `<a href="#" data-sort="${k}">${l}${f.sort === k ? (f.dir > 0 ? " ▲" : " ▼") : ""}</a>`, cls });
      $("#fc").textContent = `${rows.length} of ${total} players`;
      body = card({ title: "Player register", sql: { title: "Player register", sql: pl.sql, note: "The page’s own query: one row per player with positions, games and goal involvement." }, flush: true,
        body: dataTable([
          { ...th("player_num", "No."), fmt: (x) => `<span class="muted">${x}</span>` },
          { ...th("last_name", "Player"), fmt: (_, r) => `${esc(r.first_name)} <b>${esc(r.last_name)}</b>` },
          { ...th("team_name", "Team"), fmt: teamLink },
          { ...th("jersey_num", "#", "r") },
          { key: "positions", label: "Plays", fmt: posChips },
          th("age", "Age", "r"), th("apps", "Apps", "r"), th("starts", "Starts", "r"), th("minutes", "Min", "r"),
          { ...th("goals", "G", "r strong") }, th("assists", "A", "r"),
          { ...th("own_goals", "OG", "r"), fmt: (x) => x ? `<span class="chip red">${x}</span>` : "" }], rows, rowLink) });
    } else if (tab === "q8") {
      const og = new Set(pl.rows.filter((r) => r.own_goals > 0 && r.goals === 0).map((r) => r.player_num));
      const rows = q8.rows.filter((r) => pass({ ...byNum[r.player_num] }));
      $("#fc").textContent = `${rows.length} of ${q8.rows.length} players`;
      body = card({ title: "Players who haven’t scored yet", chips: [qChip("Q8"), reqChip("R13")], note: `A NOT EXISTS subquery. Own goals don’t count as scoring for your own side, so ${og.size} player${og.size === 1 ? "" : "s"} whose only goal went in the wrong net still show up here (marked).`, sql: { key: "players_without_goals" }, flush: true,
        body: dataTable([{ key: "player_num", label: "No.", fmt: (x) => `<span class="muted">${x}</span>` },
          { key: "last_name", label: "Player", fmt: (_, r) => `${esc(r.first_name)} <b>${esc(r.last_name)}</b>${og.has(r.player_num) ? ` <span class="chip red">own goal only</span>` : ""}` },
          { key: "team_name", label: "Team", fmt: teamLink }], rows, rowLink) });
    } else {
      const rows = stats.rows.filter((r) => pass({ ...byNum[r.player_num] }));
      $("#fc").textContent = `${rows.length} of ${stats.rows.length} players`;
      body = card({ title: "Regulars: five or more games", chips: [reqChip("R8"), reqChip("R11")], note: "GROUP BY with HAVING COUNT(*) >= 5 across plays, player and team, sorted by minutes on the pitch.", sql: { key: "player_match_statistics" }, flush: true,
        body: dataTable([{ key: "player_num", label: "No.", fmt: (x) => `<span class="muted">${x}</span>` },
          { key: "last_name", label: "Player", fmt: (_, r) => `${esc(r.first_name)} <b>${esc(r.last_name)}</b>` },
          { key: "team_name", label: "Team", fmt: teamLink },
          { key: "appearances", label: "Apps", cls: "r" }, { key: "starts", label: "Starts", cls: "r" }, { key: "total_minutes", label: "Minutes", cls: "r strong" }], rows, rowLink) });
    }
    $("#ptable").innerHTML = body;
    $$("[data-sort]").forEach((a) => (a.onclick = (e) => { e.preventDefault(); e.stopPropagation(); const k = a.dataset.sort; f.dir = f.sort === k ? -f.dir : -1; f.sort = k; draw(); }));
  };
  $$("#ptabs button").forEach((b) => (b.onclick = () => { S.playerTab = b.dataset.t; render(); }));
  $("#pq").oninput = (e) => { f.q = e.target.value; draw(); };
  $("#pteam").onchange = (e) => { f.team = e.target.value; draw(); };
  $("#ppos").onchange = (e) => { f.pos = e.target.value; draw(); };
  $("#pclear").onclick = () => { Object.assign(f, { q: "", team: "", pos: "" }); render(); };
  draw();
};

R.player = async (v, num) => {
  const d = await api("player/" + num);
  const p = d.player;
  setHead(`${p.first_name} ${p.last_name}`, `${teamLink(p.team_name)} · <a href="#/players">all players</a>`, [reqChip("R2"), reqChip("R3"), reqChip("R11"), reqChip("R13"), reqChip("R14")]);
  const maxMin = 120;
  const result = (m) => {
    const home = m.home_team === p.team_name, gf = home ? m.home_goals : m.away_goals, ga = home ? m.away_goals : m.home_goals;
    if (gf == null) return "";
    const r = gf > ga ? "W" : gf < ga ? "L" : "D";
    return `<span class="form"><i class="${r}">${r}</i></span> ${gf}–${ga}`;
  };
  v.innerHTML = `
  <div class="profile"><div class="kitband" style="background:${TEAM_COLORS[p.team_num]}"></div>
    <div class="shirt" style="background:${TEAM_COLORS[p.team_num]}">${p.jersey_num}</div>
    <div><div class="muted small" style="font-family:var(--display);text-transform:uppercase;letter-spacing:.12em">Player #${p.player_num} · ${esc(p.team_name)}</div>
      <h2>${esc(p.first_name)} ${esc(p.last_name)}</h2>
      <div class="row" style="margin-top:8px">${posChips(p.positions)}<span class="muted small">Born ${fmtDate(p.d_o_b, { month: "long", day: "numeric", year: "numeric" })} · age ${p.age}</span></div></div>
    <div class="facts"><div><b>${p.apps}</b><span>Games</span></div><div><b>${p.starts}</b><span>Starts</span></div><div><b>${p.minutes}</b><span>Minutes</span></div><div><b>${p.goals}</b><span>Goals</span></div><div><b>${p.assists}</b><span>Assists</span></div></div>
  </div>
  <div class="grid g-7-5" style="align-items:start">
    ${card({ title: "Game by game", chips: [reqChip("R11")], note: "One row per appearance in plays. The bar shows minutes on the pitch out of 90 (120 with extra time).", sql: { title: "Appearances", sql: d.sql.apps }, flush: true,
      body: dataTable([
        { key: "match_date", label: "Date", fmt: (x) => `<span class="nowrap">${fmtDate(x)}</span>` },
        { key: "home_team", label: "Game", fmt: (_, m) => `<span class="small">${esc(m.home_team)} v ${esc(m.away_team)}</span>` },
        { key: "r", label: "Result", fmt: (_, m) => result(m) },
        { key: "is_starter", label: "", fmt: (x) => x ? `<span class="chip gray">Start</span>` : `<span class="chip amber">Sub</span>` },
        { key: "minutes_played", label: "Min", fmt: (x) => `<span class="row" style="gap:6px;flex-wrap:nowrap"><span style="display:inline-block;width:${(x / maxMin) * 70}px;height:10px;background:var(--bar);border:1.5px solid var(--ink)"></span><span class="num">${x}</span></span>` },
        { key: "goals", label: "G", cls: "r strong", fmt: (x) => x || "" }, { key: "assists", label: "A", cls: "r", fmt: (x) => x || "" },
        { key: "own_goals", label: "OG", cls: "r", fmt: (x) => x ? `<span class="chip red">${x}</span>` : "" }],
        d.apps.rows, { rowClass: () => "click", rowAttr: (m) => `data-match="${m.match_num}"`, empty: "No appearances yet." }) })}
    ${card({ title: "Goals and assists", chips: [reqChip("R13"), reqChip("R14")], sql: { title: "Goal involvement", sql: d.sql.goals }, flush: true,
      body: d.goals.rows.map((g) => `<div class="fixture click" data-match="${g.match_num}" style="grid-template-columns:auto 1fr auto">
        <span class="ko">${g.minute}'</span>
        <div>${g.scored ? (g.is_own_goal ? `<b>Own goal</b> <span class="chip red">counts for the other side</span>` : `<b>Goal</b>${g.assist_first ? ` <span class="muted small">set up by ${esc(g.assist_first)} ${esc(g.assist_last)}</span>` : ""}`) : `<b>Assist</b>`}</div>
        <span class="muted small">Match ${g.match_num} · ${fmtDate(g.match_date)}</span></div>`).join("") || `<div class="empty">No goals or assists yet.</div>` })}
  </div>`;
};

R.officials = async (v) => {
  setHead("Officials", "The referees and who they’ve worked", [qChip("Q5"), reqChip("R6"), reqChip("R12")]);
  const [q5, refs] = await Promise.all([cached("q/referee_matches_worked"), cached("referees")]);
  const f = S.of ||= { q: "", cert: "" };
  const bar = `<div class="filters"><span class="lbl">Find</span>
    <div class="searchbox"><input class="in" id="fq" placeholder="Referee name or number…" value="${esc(f.q)}"></div>
    <select class="in" id="fcert"><option value="">Any certification</option>${[1, 2, 3].map((c) => `<option value="${c}" ${String(c) === f.cert ? "selected" : ""}>Level ${c}</option>`).join("")}</select>
    <span class="count" id="fc"></span></div>`;
  liveFilter(v, { bar,
    draw: () => {
      const rows = refs.rows.filter((r) => (matchesText(f.q, r.first_name + " " + r.last_name) || String(r.referee_num) === f.q) && (!f.cert || String(r.cert_level) === f.cert));
      $("#fc").textContent = `${rows.length} of ${refs.rows.length} referees`;
      return `<div class="grid g-7-5" style="align-items:start">
      ${card({ title: "All referees", chips: [reqChip("R6"), reqChip("R12")], note: "The role is stored on each assignment, not on the referee, because the same person can run the middle one week and the line the next. Click a name for their games.", sql: { title: "Referee register", sql: refs.sql }, flush: true,
        body: dataTable([{ key: "referee_num", label: "No.", fmt: (x) => `<span class="muted">${x}</span>` },
          { key: "last_name", label: "Referee", fmt: (_, r) => `${esc(r.first_name)} <b>${esc(r.last_name)}</b>` },
          { key: "phone", label: "Phone", fmt: (x) => `<span class="mono">${esc(x)}</span>` },
          { key: "cert_level", label: "Cert", cls: "c", fmt: (x) => `<span class="chip ${x === 3 ? "q" : "gray"}">Level ${x}</span>` },
          { key: "worked", label: "Worked", cls: "r strong" }, { key: "as_center", label: "Center", cls: "r" }, { key: "as_assistant", label: "Line", cls: "r" }], rows, { scroll: true, rowClass: () => "click", rowAttr: (r) => `data-href="#/referee/${r.referee_num}"`, empty: "No referee matches that search." }) })}
      <div class="stack">
        ${card({ title: "Who’s worked 3+ games", chips: [qChip("Q5")], note: `GROUP BY with HAVING COUNT(*) >= 3 over played matches. ${q5.rows.length} of ${refs.rows.length} referees make the cut.`, sql: { key: "referee_matches_worked" },
          body: bars(q5.rows.map((r) => ({ label: `${r.first_name} ${r.last_name}`, value: r.matches_worked })), { threshold: 3 }) })}
        ${card({ title: "Crew rules", chips: [reqChip("R12")], body: `<div class="stack small" style="gap:8px">
          <div>Every match gets one to three referees, and exactly one of them is in the middle.</div>
          <div>Try adding a second center referee or a third assistant and the <span class="mono">check_match_referees</span> trigger refuses it.</div>
          <div>A referee with games on record can’t be deleted (<span class="mono">ON DELETE RESTRICT</span>).</div>
          <a class="btn sm" href="#/lab" style="align-self:flex-start">See it in the Integrity Lab</a></div>` })}
      </div></div>`;
    },
    bind: (redraw) => { $("#fq").oninput = (e) => { f.q = e.target.value; redraw(); }; $("#fcert").onchange = (e) => { f.cert = e.target.value; redraw(); }; },
  });
};

R.referee = async (v, num) => {
  const d = await api("referee/" + num);
  const r = d.referee, ms = d.matches.rows;
  const played = ms.filter((m) => m.status === "played");
  setHead(`${r.first_name} ${r.last_name}`, `Referee #${r.referee_num} · <a href="#/officials">all officials</a>`, [reqChip("R6"), reqChip("R12")]);
  v.innerHTML = `
  <div class="profile"><div class="kitband" style="background:#111814"></div>
    <div class="shirt" style="background:#111814;color:var(--flood);font-size:1.6rem">REF</div>
    <div><div class="muted small" style="font-family:var(--display);text-transform:uppercase;letter-spacing:.12em">Certification level ${r.cert_level} · ${esc(r.phone)}</div>
      <h2>${esc(r.first_name)} ${esc(r.last_name)}</h2></div>
    <div class="facts"><div><b>${ms.length}</b><span>Assigned</span></div><div><b>${played.length}</b><span>Worked</span></div><div><b>${ms.filter((m) => m.role === "center").length}</b><span>Center</span></div><div><b>${ms.filter((m) => m.role === "assistant").length}</b><span>Line</span></div></div>
  </div>
  ${card({ title: "Assignments", chips: [reqChip("R12")], sql: { title: "Assignments", sql: d.sql }, flush: true,
    body: dataTable([
      { key: "match_date", label: "Date", fmt: (x) => `<span class="nowrap">${fmtDate(x)}</span>` },
      { key: "home_team", label: "Game", fmt: (_, m) => `${teamLink(m.home_team)} <span class="muted">v</span> ${teamLink(m.away_team)}` },
      { key: "home_goals", label: "Score", fmt: (_, m) => m.home_goals != null ? `<span class="score" style="font-size:.9rem;padding:1px 8px">${m.home_goals}–${m.away_goals}</span>` : `<span class="chip ${m.status === "postponed" ? "amber" : "gray"}">${m.status}</span>` },
      { key: "venue_name", label: "Venue" },
      { key: "role", label: "Role", fmt: (x) => `<span class="chip ${x === "center" ? "q" : "gray"}">${x}</span>` }],
      ms, { rowClass: () => "click", rowAttr: (m) => `data-match="${m.match_num}"`, empty: "No assignments yet." }) })}`;
};

R.venues = async (v, _, params) => {
  setHead("Venues", "The city fields we book from the parks department", [qChip("Q9"), reqChip("R4"), reqChip("R10")]);
  const [ven, q9] = await Promise.all([cached("venues"), cached("q/unused_venues")]);
  const unused = new Set(q9.rows.map((r) => r.venue_num));
  const maxM = Math.max(...ven.rows.map((r) => r.matches));
  const focus = +params.get("v") || 0;
  const f = S.vf ||= { q: "" };
  const bar = `<div class="filters"><span class="lbl">Find</span>
    <div class="searchbox"><input class="in" id="fq" placeholder="Field, street or ZIP…" value="${esc(f.q)}"></div><span class="count" id="fc"></span></div>`;
  liveFilter(v, { bar,
    draw: () => {
      const rows = ven.rows.filter((r) => matchesText(f.q, r.venue_name, r.street, r.city, r.zip_code));
      $("#fc").textContent = `${rows.length} of ${ven.rows.length} venues`;
      return `<div class="stack">
      <div class="grid" style="grid-template-columns:repeat(auto-fill,minmax(230px,1fr))">${rows.map((r) => `<div class="card card-b" id="venue-${r.venue_num}" style="display:flex;flex-direction:column;gap:8px;${r.venue_num === focus ? "background:var(--flood-soft)" : ""}">
        <div class="row" style="justify-content:space-between"><b style="font-family:var(--display);font-size:1.25rem;text-transform:uppercase">${esc(r.venue_name)}</b>${unused.has(r.venue_num) ? `<span class="chip amber">Q9 · unused</span>` : ""}</div>
        <div class="muted small">${esc(r.street)}<br>${esc(r.city)}, IL ${esc(r.zip_code)}</div>
        <div class="row small" style="justify-content:space-between"><span>Holds <b>${r.capacity}</b></span><span>${r.played} played · ${r.scheduled} coming</span></div>
        <div class="progress"><div style="width:${maxM ? (r.matches / maxM) * 100 : 0}%;background:var(--bar)"></div></div></div>`).join("") || `<div class="empty">No venue matches that search.</div>`}</div>
      <div class="grid g2">
        ${card({ title: "Fields nobody has used", chips: [qChip("Q9")], note: "LEFT JOIN venue to matches and keep the rows where nothing joined (m.match_num IS NULL).", sql: { key: "unused_venues" }, flush: true,
          body: dataTable([{ key: "venue_num", label: "No." }, { key: "venue_name", label: "Venue", fmt: (x) => `<b>${esc(x)}</b>` }, { key: "capacity", label: "Capacity", cls: "r" }], q9.rows, { empty: "Every venue has hosted at least one match." }) })}
        ${card({ title: "Why there’s a zip_area table", chips: [reqChip("R4")], sql: { title: "Venue with city", sql: ven.sql },
          body: `<div class="stack small" style="gap:10px"><div>Our first <span class="mono">venue</span> table kept <b>city</b> right next to <b>zip_code</b>. The ZIP already tells you the city, so that’s a transitive dependency and the table wasn’t in 3NF.</div>
          <div class="flow"><span class="n">venue(…, zip_code, city)</span><span class="a">→</span><span class="n">venue(…, zip_code)</span><span class="a">+</span><span class="n">zip_area(zip_code, city)</span></div>
          <div>Lakefront Field and Riverside Field share 60615, so “Chicago” is now written once instead of twice.</div></div>` })}
      </div></div>`;
    },
    bind: (redraw) => { $("#fq").oninput = (e) => { f.q = e.target.value; redraw(); }; },
  });
  if (focus) setTimeout(() => $("#venue-" + focus)?.scrollIntoView({ block: "center" }), 50);
};

/* ------------------------------------------------------------------ global search (press / or Ctrl+K) */
const SP = { items: [], sel: 0, seq: 0 };
function markHit(text, q) {
  const t = esc(text); if (!q) return t;
  const i = String(text).toLowerCase().indexOf(q.toLowerCase());
  return i < 0 ? t : esc(String(text).slice(0, i)) + `<mark>${esc(String(text).slice(i, i + q.length))}</mark>` + esc(String(text).slice(i + q.length));
}
async function runSearch(raw) {
  const q = raw.trim().replace(/^#/, "").replace(/^match\s+/i, "");
  const box = $("#sp");
  if (!q) {
    box.innerHTML = `<div class="none">Search across the whole league.</div><div class="tips">Try <b>jackson</b>, <b>goalkeeper</b>, <b>#9</b> (shirt number), <b>lions v rovers</b>, <b>match 7</b> or <b>60615</b>.</div>`;
    SP.items = []; box.classList.add("open"); return;
  }
  const my = ++SP.seq;
  const d = await api("search/" + encodeURIComponent(q));
  if (my !== SP.seq) return;
  const g = d.groups, items = [];
  const add = (group, href, html, meta) => items.push({ group, href, html, meta });
  (g.teams || []).forEach((t) => add("Teams", `#/team/${t.team_num}`, `${crest(t)}<span>${markHit(t.team_name, q)}</span>`, esc(t.neighborhood)));
  (g.players || []).forEach((p) => add("Players", `#/player/${p.player_num}`, `${crest(p.team_num)}<span>${markHit(p.first_name + " " + p.last_name, q)} <span class="muted small">#${p.jersey_num}</span></span>`, `${esc(p.team_name)} · ${esc((p.positions || "").replace(/,/g, ", "))}`));
  (g.matches || []).forEach((m) => add("Matches", `#/results?m=${m.match_num}`, `<span>${esc(m.home_team)} <b>${m.home_goals != null ? m.home_goals + "–" + m.away_goals : "v"}</b> ${esc(m.away_team)}</span>`, `Match ${m.match_num} · ${fmtDate(m.match_date)}`));
  (g.referees || []).forEach((r) => add("Referees", `#/referee/${r.referee_num}`, `<span>${markHit(r.first_name + " " + r.last_name, q)}</span>`, `Level ${r.cert_level}`));
  (g.venues || []).forEach((x) => add("Venues", `#/venues?v=${x.venue_num}`, `<span>${markHit(x.venue_name, q)}</span>`, `${esc(x.street)}, ${esc(x.zip_code)}`));
  SP.items = items; SP.sel = 0;
  let html = "", last = "";
  items.forEach((it, i) => { if (it.group !== last) { html += `<div class="grp">${it.group}</div>`; last = it.group; } html += `<a class="it ${i === 0 ? "sel" : ""}" href="${it.href}" data-i="${i}">${it.html}<span class="meta">${it.meta}</span></a>`; });
  box.innerHTML = (html || `<div class="none">Nothing found for “${esc(q)}”.</div>`) + `<div class="tips">↑ ↓ to move · Enter to open · Esc to close · ${sqlBtn({ title: "Search queries", sql: Object.values(d.sql).join(";\n\n"), note: "Every search is a set of parameterized LIKE queries, one per kind of thing." }, "SQL")}</div>`;
  box.classList.add("open");
}
function spMove(dir) {
  const els = $$("#sp a.it"); if (!els.length) return;
  SP.sel = (SP.sel + dir + els.length) % els.length;
  els.forEach((e, i) => e.classList.toggle("sel", i === SP.sel)); els[SP.sel].scrollIntoView({ block: "nearest" });
}
function spClose() { $("#sp").classList.remove("open"); }
(() => {
  const gq = $("#gq");
  gq.addEventListener("input", () => { clearTimeout(SP.t); SP.t = setTimeout(() => runSearch(gq.value), 120); });
  gq.addEventListener("focus", () => runSearch(gq.value));
  gq.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { e.preventDefault(); spMove(1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); spMove(-1); }
    else if (e.key === "Enter") { const it = SP.items[SP.sel]; if (it) { location.hash = it.href; spClose(); gq.blur(); } }
    else if (e.key === "Escape") { spClose(); gq.blur(); }
  });
  $("#sp").addEventListener("click", (e) => { if (e.target.closest("a.it")) { spClose(); gq.blur(); } });
  document.addEventListener("click", (e) => { if (!e.target.closest("#gsearch")) spClose(); });
  document.addEventListener("keydown", (e) => {
    if ((e.key === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !e.target.matches("input, textarea, select"))) { e.preventDefault(); gq.focus(); gq.select(); }
  });
})();

/* ------------------------------------------------------------------ operations (Q10, Q11) */
R.operations = async (v, _, params) => {
  setHead("Operations", "Mid-season changes, run as transactions", [qChip("Q10"), qChip("Q11")]);
  const all = await cached("matches");
  const ven = await cached("venues");
  const movable = all.rows.filter((m) => m.status !== "played").sort((a, b) => (a.status !== "scheduled") - (b.status !== "scheduled") || a.match_num - b.match_num);
  const selM = +(params.get("match") || S.opsMatch || movable[0]?.match_num);
  S.opsMatch = selM;
  const m = all.rows.find((x) => x.match_num === selM);
  const slots = ven.rows.map((vn) => {
    const busy = all.rows.find((x) => x.venue_num === vn.venue_num && x.match_date === m.match_date && x.kickoff_time === m.kickoff_time && x.match_num !== m.match_num);
    return { ...vn, busy, current: vn.venue_num === m.venue_num };
  });
  const target = S.opsVenue && slots.find((s) => s.venue_num === S.opsVenue) ? S.opsVenue : slots.find((s) => !s.busy && !s.current)?.venue_num;
  v.innerHTML = `<div class="stack">
  <div class="row" style="justify-content:space-between"><div class="muted small">Both operations come from <span class="mono">queries.sql</span>, parameterized so you can pick the team, match and venue.</div><button class="btn" id="resetDb" title="Reload schema.sql and data.sql">↺ Reset database to sample data</button></div>
  <div class="grid g2" style="align-items:start">
    ${card({ title: "Q10 · Remove a team", chips: [qChip("Q10"), reqChip("R8"), reqChip("R9")], sql: { key: "team_removal" },
      note: "Matches reference teams with ON DELETE RESTRICT, so the team’s matches are deleted first; then deleting the team cascades to its players.",
      body: `<div class="stack" style="gap:14px">
        <div class="row"><select class="in" id="rmTeam">${S.teams.map((t) => `<option value="${t.team_num}" ${t.team_num === (S.rmTeam || 8) ? "selected" : ""}>${esc(t.team_name)}</option>`).join("")}</select>
          <button class="btn primary" id="rmSim">Simulate (ROLLBACK)</button><button class="btn danger" id="rmCommit">Remove for real (COMMIT)</button></div>
        <div class="flow"><span class="n">DELETE matches</span><span class="a">⇒ cascades</span><span class="n">plays · goal · match_referee</span></div>
        <div class="flow"><span class="n">DELETE team</span><span class="a">⇒ cascades</span><span class="n">player</span><span class="a">⇒</span><span class="n">player_position</span></div>
        <div id="rmOut"></div></div>` })}
    ${card({ title: "Q11 · Relocate a scheduled match", chips: [qChip("Q11"), reqChip("R10")], sql: { key: "match_relocation" },
      note: "A single UPDATE … LEFT JOIN checks the target venue is free at that date and kickoff; if not, zero rows change.",
      body: `<div class="stack" style="gap:14px">
        <select class="in" id="mvMatch">${movable.map((x) => `<option value="${x.match_num}" ${x.match_num === selM ? "selected" : ""}>Match ${x.match_num} · ${fmtDate(x.match_date)} ${fmtTime(x.kickoff_time)} · ${esc(x.home_team)} v ${esc(x.away_team)}${x.status !== "scheduled" ? " (" + x.status + ")" : ""}</option>`).join("")}</select>
        <div class="small muted">Currently at <b style="color:var(--ink)">${esc(m.venue_name)}</b> on ${fmtDate(m.match_date)} at ${fmtTime(m.kickoff_time)}. Pick a target venue for that slot:</div>
        <div class="slot">${slots.map((s) => `<button class="v ${s.busy ? "busy" : ""} ${s.venue_num === target ? "sel" : ""}" data-v="${s.venue_num}"><b>${esc(s.venue_name)}</b>${s.current ? "current venue" : s.busy ? `busy · match ${s.busy.match_num}` : "free at this time"}</button>`).join("")}</div>
        <div class="row"><button class="btn navy" id="mvGo">Relocate (COMMIT)</button><span class="muted small">Busy venues stay clickable so you can watch the guard refuse.</span></div>
        <div id="mvOut"></div></div>` })}
  </div></div>`;

  $("#resetDb").onclick = async () => { const b = $("#resetDb"); b.disabled = true; b.textContent = "Reloading…"; await post("reset"); invalidate(); await loadBase(); toast("Database reset from schema.sql + data.sql"); render(); };
  $("#rmTeam").onchange = (e) => (S.rmTeam = +e.target.value);
  const runRemove = async (commit) => {
    const t = +$("#rmTeam").value; S.rmTeam = t;
    const d = await post("remove-team", { team_num: t, commit });
    const name = S.byNum[t]?.team_name;
    const keys = [["teams_in_league", "Teams in league"], ["players", "Players"], ["positions", "Player positions"], ["matches", "Matches"], ["appearances", "Appearances (plays)"], ["goals", "Goals"], ["referee_assignments", "Referee assignments"]];
    $("#rmOut").innerHTML = `<div class="stack" style="gap:12px">
      <div class="callout ${commit ? "bad" : "ok"}">${commit ? `<b>Committed.</b> ${esc(name)} is gone for good. Use “Reset database” to restore the sample data.` : `<b>Rolled back.</b> This is what removing ${esc(name)} would do — nothing was saved.`}</div>
      <div class="compare"><span class="h">For team ${t}</span><span class="h r">Before</span><span></span><span class="h r">After</span>
        ${keys.map(([k, l]) => `<span>${l}</span><span class="r num">${d.before[k]}</span><span class="arrow">→</span><span class="r num"><b>${d.after[k]}</b></span>`).join("")}</div>
      <div>${d.steps.map((s) => `<pre class="sql" style="margin-top:8px">${hl(s.sql)}<span class="cm">  -- ${s.affected} row(s)</span></pre>`).join("")}</div>
      <details><summary class="small" style="cursor:pointer">League table as seen <i>inside</i> the transaction (${d.league_table_inside_txn.rows.length} teams)</summary>
        ${dataTable([{ key: "team_name", label: "Team", fmt: teamLink }, { key: "played", label: "P", cls: "r" }, { key: "points", label: "Pts", cls: "r strong" }], d.league_table_inside_txn.rows)}</details></div>`;
    if (commit) { invalidate(); await loadBase(); }
  };
  $("#rmSim").onclick = () => runRemove(false);
  $("#rmCommit").onclick = (e) => {
    const b = e.currentTarget;
    if (b.dataset.armed) { delete b.dataset.armed; b.textContent = "Remove for real (COMMIT)"; runRemove(true); }
    else { b.dataset.armed = 1; b.textContent = "Click again to confirm"; setTimeout(() => { if (b.dataset.armed) { delete b.dataset.armed; b.textContent = "Remove for real (COMMIT)"; } }, 4000); }
  };
  $("#mvMatch").onchange = (e) => { S.opsVenue = null; location.hash = "#/operations?match=" + e.target.value; };
  $$(".slot .v").forEach((b) => (b.onclick = () => { $$(".slot .v").forEach((x) => x.classList.remove("sel")); b.classList.add("sel"); S.opsVenue = +b.dataset.v; }));
  $("#mvGo").onclick = async () => {
    const vn = +($(".slot .v.sel")?.dataset.v || 0);
    if (!vn) return toast("Pick a venue first");
    const d = await post("relocate", { match_num: selM, venue_num: vn });
    invalidate();
    $("#mvOut").innerHTML = `<div class="stack" style="gap:10px"><div class="callout ${d.moved ? "ok" : "warn"}"><b>${d.moved ? "Committed — 1 row updated." : "0 rows updated."}</b> ${esc(d.reason)}</div>
      <div class="compare" style="grid-template-columns:1fr auto auto auto"><span>Venue</span><span><b>${esc(d.before.venue_name)}</b></span><span class="arrow">→</span><span><b>${esc(d.after.venue_name)}</b></span></div>
      <pre class="sql">${hl(d.sql)}</pre></div>`;
    if (d.moved) toast(`Match ${selM} moved to ${d.after.venue_name}`);
  };
};

/* ------------------------------------------------------------------ integrity lab */
function shortErr(m) {
  const fk = m.match(/FOREIGN KEY \(`(\w+)`\) REFERENCES `(\w+)`/);
  return fk ? m.replace(/\s*\(`[\s\S]*$/, "") + ` (${fk[1]} → ${fk[2]})` : m;
}
const MECH_ORDER = ["UNIQUE", "CHECK", "FOREIGN KEY", "FK RESTRICT", "TRIGGER", "Control"];
R.lab = async (v) => {
  setHead("Integrity Lab", "Try to break the rules — the database says no", []);
  const reqs = await loadReqs();
  const tests = reqs.lab;
  const done = tests.filter((t) => S.lab[t.id]);
  const passed = done.filter((t) => S.lab[t.id].passed).length;
  const counts = Object.fromEntries(MECH_ORDER.map((m) => [m, tests.filter((t) => t.mech === m).length]));
  const verdict = (t) => {
    const r = S.lab[t.id];
    if (!r) return `<div class="verdict idle"><b>Not run yet</b>${t.expect === "allowed" ? "Expected: accepted" : "Expected: rejected"}</div>`;
    if (r.expect === "allowed") return `<div class="verdict ${r.passed ? "pass" : "fail"}"><b>${r.passed ? "✓ Accepted (control case)" : "✗ Unexpectedly rejected"}</b><span class="err">${esc(r.message)} · rolled back</span></div>`;
    return `<div class="verdict ${r.passed ? "pass" : "fail"}" title="${esc(r.message)}"><b>${r.passed ? "✓ Rejected by MySQL" : "✗ Was NOT rejected"}</b><span class="err">${r.code ? "ERROR " + r.code + ": " : ""}${esc(shortErr(r.message))}</span></div>`;
  };
  const byReq = groupBy(tests, (t) => t.req);
  v.innerHTML = `<div class="stack">
    <div class="grid" style="grid-template-columns:1.1fr 2fr">
      <div class="card card-b"><div class="muted small">Behaving as designed</div><div class="big-stat">${passed}<span class="muted" style="font-size:1.2rem"> / ${tests.length}</span></div>
        <div class="progress" style="margin:10px 0 14px"><div style="width:${(passed / tests.length) * 100}%"></div></div>
        <button class="btn primary" id="runAll">▶ Run all ${tests.length} tests</button></div>
      <div class="card card-b small" style="display:flex;flex-direction:column;gap:10px;justify-content:center">
        <div>Each test sends a bad <span class="mono">INSERT</span>, <span class="mono">UPDATE</span> or <span class="mono">DELETE</span> to MySQL inside <span class="mono">START TRANSACTION … ROLLBACK</span>, so the sample data never changes. The error text below is MySQL’s own.</div>
        <div class="row">${MECH_ORDER.map((m) => `<span class="chip ${m === "TRIGGER" ? "q" : m === "Control" ? "gray" : ""}">${m} × ${counts[m]}</span>`).join("")}</div>
        <div class="muted">Declarative constraints (PK, UNIQUE, FK, CHECK) cover single-row rules. Rules that look at <i>other rows</i> — “scorer must play for one of the two teams”, “max one center referee” — need the five <b>BEFORE INSERT triggers</b>.</div></div>
    </div>
    <div class="card"><div class="card-b flush">${[...byReq].map(([req, ts]) => ts.map((t) => `<div class="lab-row" id="lab-${t.id}">
        <div>${reqChip(req)}</div><div><span class="chip ${t.mech === "TRIGGER" ? "q" : t.mech === "Control" ? "gray" : ""}">${t.mech}</span></div>
        <div><div class="ttl">${esc(t.title)}</div><code>${esc((S.lab[t.id]?.sql || t.sql || ["(computed at run time)"]).join("; "))}</code></div>
        <div class="row" style="flex-wrap:nowrap;align-items:flex-start">${verdict(t)}<button class="btn sm" data-run="${t.id}" title="Run this test">▶</button></div></div>`).join("")).join("")}</div></div></div>`;
  $("#runAll").onclick = async () => { $("#runAll").textContent = "Running…"; (await post("lab/all")).forEach((r) => (S.lab[r.id] = r)); render(); toast("All integrity tests finished"); };
  $$("[data-run]").forEach((b) => (b.onclick = async () => { const [r] = await post("lab/" + b.dataset.run); S.lab[r.id] = r; render(); }));
};

/* ------------------------------------------------------------------ schema */
const TABLE_ORDER = ["team", "player", "player_position", "zip_area", "venue", "matches", "referee", "match_referee", "plays", "goal"];
const TABLE_INFO = {
  team: ["Entity", ["R1", "R8"]], player: ["Entity", ["R2", "R8"]], player_position: ["Multivalued attribute", ["R3"]], zip_area: ["Normalization (3NF)", ["R4"]],
  venue: ["Entity", ["R4", "R10"]], matches: ["Entity", ["R5", "R9", "R10"]], referee: ["Entity", ["R6"]], match_referee: ["M:N relationship", ["R12"]],
  plays: ["M:N relationship", ["R11"]], goal: ["Entity", ["R7", "R13", "R14"]],
};
R.schema = async (v) => {
  setHead("Schema", "10 tables, all in 3NF — read live from information_schema", []);
  const s = await cached("schema");
  const clean = (c) => c.replace(/_utf8mb4\\?'/g, "'").replace(/\\'/g, "'").replace(/`/g, "");
  const fkOf = (t, c) => s.fks.find((f) => f.t === t && f.c === c);
  v.innerHTML = `<div class="stack">
    <div class="grid g4">
      <div class="card card-b"><div class="muted small">Tables</div><div class="big-stat">${TABLE_ORDER.length}</div><div class="small muted">6 entities · 1 multivalued · 2 M:N · 1 for 3NF</div></div>
      <div class="card card-b"><div class="muted small">Foreign keys</div><div class="big-stat">${s.fks.length}</div><div class="small muted">CASCADE, RESTRICT and SET NULL chosen per relationship</div></div>
      <div class="card card-b"><div class="muted small">CHECK + UNIQUE</div><div class="big-stat">${s.checks.length + s.unique.length}</div><div class="small muted">${s.checks.length} checks · ${s.unique.length} unique keys</div></div>
      <div class="card card-b"><div class="muted small">Triggers</div><div class="big-stat">${s.triggers.length}</div><div class="small muted">for cross-row rules R3, R11–R14</div></div>
    </div>
    <div class="erd">${TABLE_ORDER.map((t) => {
      const cols = s.columns.filter((c) => c.t === t);
      const [kind, rq] = TABLE_INFO[t];
      const uq = s.unique.filter((u) => u.t === t), ck = s.checks.filter((c) => c.t === t), tr = s.triggers.filter((x) => x.t === t);
      return `<div class="tbl" id="tbl-${t}"><div class="th">${t}<span>${s.rows[t]} rows</span></div>
        <div class="tag" style="display:flex;gap:4px;flex-wrap:wrap;align-items:center"><span>${kind}</span>${rq.map(reqChip).join("")}</div>
        ${cols.map((c) => { const fk = fkOf(t, c.c); return `<div class="col"><span class="k ${c.k === "PRI" ? "" : fk ? "fk" : ""}">${c.k === "PRI" ? "PK" : fk ? "FK" : ""}</span><span title="${fk ? `→ ${fk.rt}.${fk.rc} ON DELETE ${fk.on_delete}` : ""}">${c.c}${c.nullable === "YES" ? "<span class='ty'>?</span>" : ""}</span><span class="ty">${c.type.replace("varchar", "vchar")}</span></div>`; }).join("")}
        ${uq.length || ck.length || tr.length ? `<div class="tag">${uq.map((u) => `UNIQUE (${u.cols.replace(/,/g, ", ")})`).join("<br>")}${uq.length && ck.length ? "<br>" : ""}${ck.map((c) => `CHECK ${esc(clean(c.clause))}`).join("<br>")}${tr.map((x) => `<br>TRIGGER ${x.name}`).join("")}</div>` : ""}
      </div>`;
    }).join("")}</div>
    <div class="grid g-7-5">
      ${card({ title: "Foreign keys and delete rules", flush: true, body: dataTable([
        { key: "t", label: "From", fmt: (x, r) => `<span class="mono">${x}.${r.c}</span>` },
        { key: "rt", label: "References", fmt: (x, r) => `<span class="mono">${x}.${r.rc}</span>` },
        { key: "on_delete", label: "On delete", fmt: (x) => `<span class="chip ${x === "CASCADE" ? "q" : x === "SET NULL" ? "amber" : "gray"}">${x}</span>` }], s.fks) })}
      ${card({ title: "Design decisions", body: `<div class="stack small" style="gap:12px">
        <div><b>Role belongs to the assignment.</b> A referee can be center in one match and assistant in another, so <span class="mono">role</span> sits on <span class="mono">match_referee</span>, not <span class="mono">referee</span>.</div>
        <div><b>Minutes and “started” belong to the appearance.</b> They change match to match, so they live on <span class="mono">plays</span>.</div>
        <div><b>Scores are never stored.</b> They’re derived from goals by two views, so a corrected goal fixes the score and the table automatically.</div>
        <div><b>City moved to zip_area</b> to remove the transitive dependency zip_code → city (3NF).</div>
        <div><b>Delete rules follow the domain.</b> Players vanish with their team (CASCADE); a venue or referee with history can’t be deleted (RESTRICT); a deleted assister just clears the assist (SET NULL).</div></div>` })}
    </div></div>`;
};

/* ------------------------------------------------------------------ requirements traceability */
async function loadReqs() { return (S.reqs ||= await api("requirements")); }
R.requirements = async (v, focus) => {
  setHead("Requirements", "Every D1 requirement, where it is implemented, and where to see it", []);
  const rq = await loadReqs();
  if (!rq.lab.some((t) => S.lab[t.id])) (await post("lab/all")).forEach((r) => (S.lab[r.id] = r));  // rolled back, safe to run
  const labStat = (ids) => ids.map((id) => { const r = S.lab[id]; return `<a class="chip ${r ? (r.passed ? "q" : "red") : "gray"}" href="#/lab" title="${esc(rq.lab.find((t) => t.id === id)?.title)}">${r ? (r.passed ? "✓" : "✗") : "○"} ${id.split("_").slice(1).join(" ")}</a>`; }).join("");
  const ran = rq.lab.filter((t) => S.lab[t.id]), ok = ran.filter((t) => S.lab[t.id].passed).length;
  const tab = S.reqTab || (focus && focus.startsWith("Q") ? "q" : "r");
  const reqRow = (r) => `<div class="req" id="req-${r.id}"><div class="id">${r.id}<div><span class="chip ${r.group === "Data" ? "" : "amber"}">${r.group}</span></div></div>
    <div><div class="ttl">${esc(r.title)}</div><div class="txt">${esc(r.text)}</div></div>
    <div><div class="small muted" style="margin-bottom:4px">Implemented by <span class="mono" style="color:var(--ink)">${esc(r.where)}</span></div><ul>${r.how.map((h) => `<li>${esc(h)}</li>`).join("")}</ul><div class="row" style="gap:4px;margin-top:8px">${labStat(r.lab)}</div></div>
    <div class="acts"><a class="btn sm" href="${r.page}">See it →</a><span class="chip q">✓ Implemented</span></div></div>`;
  const qRow = (q) => `<div class="req" id="req-${q.id}"><div class="id">${q.id}<div><span class="chip q">Query</span></div></div>
    <div><div class="ttl">${esc(q.title)}</div><div class="txt">${esc(q.text)}</div></div>
    <div><div class="small muted" style="margin-bottom:4px">Built on</div><div class="row" style="gap:4px">${q.meta.reqs.map(reqChip).join("")}</div><div class="small" style="margin-top:8px"><span class="muted">SQL feature:</span> ${esc(q.meta.kind)}</div></div>
    <div class="acts">${sqlBtn({ key: q.key }, "View SQL")}<a class="btn sm" href="${q.page}">See it →</a></div></div>`;
  v.innerHTML = `<div class="stack">
    <div class="cover">
      <div class="card card-b"><div class="muted small">Data requirements</div><div class="big-stat">7<span class="muted" style="font-size:1.1rem">/7</span></div><div class="small muted">R1–R7 · six entities + positions</div></div>
      <div class="card card-b"><div class="muted small">Constraints</div><div class="big-stat">7<span class="muted" style="font-size:1.1rem">/7</span></div><div class="small muted">R8–R14 · keys, checks, triggers</div></div>
      <div class="card card-b"><div class="muted small">Query requirements</div><div class="big-stat">11<span class="muted" style="font-size:1.1rem">/11</span></div><div class="small muted">Q1–Q11 · each has a live page</div></div>
      <div class="card card-b"><div class="muted small">Integrity tests passing</div><div class="big-stat">${ran.length ? ok : "–"}<span class="muted" style="font-size:1.1rem">/${rq.lab.length}</span></div><div class="small">${ran.length ? "" : `<a href="#/lab">Run the lab →</a>`}</div></div>
    </div>
    <div class="row"><div class="tabs" id="rtabs"><button data-t="r" class="${tab === "r" ? "on" : ""}">Data &amp; constraints (R1–R14)</button><button data-t="q" class="${tab === "q" ? "on" : ""}">Queries (Q1–Q11)</button></div>
      <span class="muted small">Source: D1 requirements document · client interview with the LCSL commissioner</span></div>
    <div class="card">${tab === "r" ? rq.data.map(reqRow).join("") : rq.queries.map(qRow).join("")}</div></div>`;
  $$("#rtabs button").forEach((b) => (b.onclick = () => { S.reqTab = b.dataset.t; location.hash = "#/requirements"; render(); }));
  if (focus) {
    S.reqTab = null;
    const el = $("#req-" + focus);
    if (el) { el.classList.add("flash"); el.scrollIntoView({ block: "center" }); setTimeout(() => el.classList.remove("flash"), 2500); }
  }
};

/* ------------------------------------------------------------------ console */
R.console = async (v) => {
  setHead("SQL Console", "Read-only: runs inside START TRANSACTION READ ONLY", []);
  const samples = Object.values(S.catalog).filter((c) => c.qid || c.key === "player_match_statistics").filter((c) => !/START TRANSACTION/.test(c.sql));
  const extra = [["Show triggers", "SHOW TRIGGERS"], ["Describe matches", "DESCRIBE matches"], ["Own goals", "SELECT g.goal_num, g.match_num, g.minute, p.first_name, p.last_name, t.team_name\nFROM goal g JOIN player p ON p.player_num = g.scorer_num JOIN team t ON t.team_num = p.team_num\nWHERE g.is_own_goal = TRUE"]];
  const sql = S.consoleSql || samples[0].sql.replace(/^--.*\n/gm, "").trim();
  v.innerHTML = `<div class="stack">
    ${card({ title: "Query", actions: `<select class="in" id="csample"><option value="">Load a sample…</option>${samples.map((c) => `<option value="k:${c.key}">${c.qid || "Extra"} · ${esc(c.name)}</option>`).join("")}${extra.map(([l], i) => `<option value="e:${i}">${l}</option>`).join("")}</select>`,
      body: `<textarea class="in" id="csql" spellcheck="false">${esc(sql)}</textarea><div class="row" style="margin-top:10px"><button class="btn primary" id="crun">▶ Run</button><span class="muted small"><span class="kbd">Ctrl</span>+<span class="kbd">Enter</span> · writes are blocked by MySQL itself</span><span class="spacer" style="flex:1"></span><span id="cmeta" class="muted small"></span></div>` })}
    <div id="cout"></div></div>`;
  const run = async () => {
    const q = $("#csql").value; S.consoleSql = q;
    const t0 = performance.now();
    try {
      const d = await post("sql", { sql: q });
      $("#cmeta").textContent = `${d.rows.length} row${d.rows.length === 1 ? "" : "s"} · ${Math.round(performance.now() - t0)} ms`;
      $("#cout").innerHTML = card({ title: "Result", flush: true, body: dataTable(d.columns.map((c) => ({ key: c, label: esc(c), fmt: (x) => x === null ? `<span class="muted">NULL</span>` : esc(x) })), d.rows, { scroll: true }) });
    } catch (e) { $("#cmeta").textContent = ""; $("#cout").innerHTML = `<div class="callout bad"><b>${e.code ? "ERROR " + e.code : "Error"}</b> ${esc(e.message)}</div>`; }
  };
  $("#crun").onclick = run;
  $("#csql").onkeydown = (e) => { if ((e.ctrlKey || e.metaKey) && e.key === "Enter") { e.preventDefault(); run(); } };
  $("#csample").onchange = (e) => {
    const [k, id] = e.target.value.split(":");
    if (!k) return;
    $("#csql").value = k === "k" ? S.catalog[id].sql.replace(/^--.*\n/gm, "").trim() : extra[+id][1];
    run();
  };
  if (S.consoleSql) run();
};

/* ================================================================== router */
async function render() {
  const raw = location.hash.replace(/^#\/?/, "");
  const [path, qs] = raw.split("?");
  const [name, arg] = path.split("/");
  const fn = R[name] || R[""];
  $$("#nav a").forEach((a) => a.classList.toggle("active", a.dataset.r === ({ team: "teams", player: "players", referee: "officials" }[name] || name)));
  const v = $("#view");
  try { await fn(v, arg, new URLSearchParams(qs || "")); }
  catch (e) { console.error(e); v.innerHTML = `<div class="callout bad"><b>Could not load this page.</b> ${esc(e.message)}</div>`; }
  if (S.tourOn) tourAfterRender();
}
window.addEventListener("hashchange", () => { closeMatch(); spClose(); render().then(() => { if (!location.hash.includes("requirements/")) window.scrollTo(0, 0); }); });

/* ================================================================== demo tour */
const TOUR = [
  { r: "#/", t: "Where we started", x: "The commissioner was running eight teams, 112 players and 56 games out of spreadsheets. Everything on this screen comes straight out of MySQL, and the table and scores are worked out from the goals every time." },
  { r: "#/schedule", t: "Q1 · What’s coming up", x: "Matches joined to team twice (home and away) and to venue, filtered to scheduled games. Hit </> SQL on any panel to see the exact query from queries.sql." },
  { r: "#/results", t: "Q2 · Scores come from goals", x: "Two views turn goal rows into scores. Match 7 has two own goals, and each one is credited to the other side (R7).", a: () => openMatch(7) },
  { r: "#/standings", t: "Q3 and Q4 · The table", x: "A CTE turns each match into two team rows, then adds up wins, draws and points. Q4 keeps teams with 10+ goals, so Lions FC drops out." },
  { r: "#/team/1", t: "Q6 and Q7 · A club page", x: "RANK() orders scorers inside each team and ROW_NUMBER() picks the last two games. Click any player to open their page." },
  { r: "#/player/212", t: "A player page", x: "Every appearance with minutes and whether he started (R11), plus each goal and assist with the minute it happened." },
  { r: "#/players", t: "Q8 · Searching players", x: "Filter by name, shirt number, team or position. The second tab is Q8: a NOT EXISTS query for players who haven’t scored." },
  { r: "#/officials", t: "Q5 · Referees", x: "Who has worked three or more games. The role sits on each assignment, and a trigger makes sure there’s only ever one center referee." },
  { r: "#/venues", t: "Q9 and 3NF", x: "An outer join shows Riverside Field has never been used. City lives in zip_area because the ZIP already decides it." },
  { r: "#/schema", t: "The schema", x: "Ten tables read live from information_schema: 13 foreign keys, each with a deliberate delete rule, plus 12 CHECKs, 5 unique keys and 5 triggers." },
  { r: "#/lab", t: "Integrity Lab", x: "24 attempts to sneak bad data in, plus one valid insert. MySQL turns down every bad one, and everything is rolled back afterwards.", a: () => $("#runAll")?.click() },
  { r: "#/operations", t: "Q10 and Q11 · Changes mid-season", x: "Pretend to remove Lincoln Park Hawks and watch what goes with them, then roll it back. Moving a game only works if the new field is free." },
  { r: "#/requirements", t: "Every requirement, accounted for", x: "R1 to R14 and Q1 to Q11, each linked to the table, the SQL and the page that shows it. Press / any time to search the whole league." },
];
function tourShow() {
  const s = TOUR[S.tourI];
  $("#tourStep").textContent = `Step ${S.tourI + 1} of ${TOUR.length}`;
  $("#tourTitle").textContent = s.t; $("#tourText").textContent = s.x;
  $("#tourDots").innerHTML = TOUR.map((_, i) => `<i class="${i === S.tourI ? "on" : ""}"></i>`).join("");
  $("#tourPrev").disabled = S.tourI === 0;
  $("#tourNext").textContent = S.tourI === TOUR.length - 1 ? "Finish ✓" : "Next →";
  S.tourPending = true;
  if (location.hash === s.r || (s.r === "#/" && !location.hash)) render(); else location.hash = s.r;
}
function tourAfterRender() { if (S.tourPending) { S.tourPending = false; const a = TOUR[S.tourI].a; if (a) setTimeout(a, 450); } }
function tourStart() { S.tourOn = true; S.tourI = 0; $("#tour").classList.add("open"); tourShow(); }
function tourEnd() { S.tourOn = false; $("#tour").classList.remove("open"); }
$("#tourBtn").onclick = tourStart; $("#tourEnd").onclick = tourEnd;
$("#tourPrev").onclick = () => { if (S.tourI > 0) { S.tourI--; closeMatch(); tourShow(); } };
$("#tourNext").onclick = () => { if (S.tourI < TOUR.length - 1) { S.tourI++; closeMatch(); tourShow(); } else tourEnd(); };

$("#presentBtn").onclick = () => { document.body.classList.toggle("present"); $("#presentBtn").classList.toggle("on"); };
document.addEventListener("keydown", (e) => {
  if (e.target.matches("input, textarea, select")) return;
  if (e.key === "Escape") { closeSql(); closeMatch(); spClose(); }
  else if (e.key === "p" || e.key === "P") $("#presentBtn").click();
  else if (e.key === "t" || e.key === "T") S.tourOn ? tourEnd() : tourStart();
  else if (S.tourOn && e.key === "ArrowRight") $("#tourNext").click();
  else if (S.tourOn && e.key === "ArrowLeft") $("#tourPrev").click();
});

/* ================================================================== boot */
async function loadBase() {
  const [teams, cat] = await Promise.all([api("teams"), api("catalog")]);
  S.teams = teams.rows; S.byName = {}; S.byNum = {};
  teams.rows.forEach((t) => { S.byName[t.team_name] = t; S.byNum[t.team_num] = t; });
  S.catalog = Object.fromEntries(cat.map((c) => [c.key, c]));
}
(async function boot() {
  try {
    await loadBase();
    const st = await api("status");
    $("#dbstat").innerHTML = `<span class="dot ok"></span>MySQL ${esc(st.version.split("-")[0])} · ${esc(st.db)}`;
  } catch (e) {
    $("#dbstat").innerHTML = `<span class="dot bad"></span>database offline`;
    $("#view").innerHTML = `<div class="callout bad"><b>Can’t reach the database.</b> ${esc(e.message)}<br>Start MySQL and run <span class="mono">python app/server.py</span>. See app/README.md.</div>`;
    return;
  }
  render();
})();
