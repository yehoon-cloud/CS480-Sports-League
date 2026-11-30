"""LCSL League Manager: a small web front end over the CS 480 MySQL database.

Run:   pip install -r app/requirements.txt
       python app/server.py            (then open http://localhost:8000)

Every report runs the SQL from queries.sql verbatim (loaded at startup), and the
UI can show that SQL next to the result. Settings come from environment variables:
DB_HOST, DB_PORT, DB_USER, DB_PASSWORD, DB_NAME, PORT.
"""
import datetime
import decimal
import json
import os
import re
import sys
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

import pymysql

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lab  # noqa: E402
import requirements as reqs  # noqa: E402
import sqlfiles  # noqa: E402

DB = dict(
    host=os.environ.get("DB_HOST", "127.0.0.1"),
    port=int(os.environ.get("DB_PORT", "3306")),
    user=os.environ.get("DB_USER", "root"),
    password=os.environ.get("DB_PASSWORD", ""),
    charset="utf8mb4",
)
DB_NAME = os.environ.get("DB_NAME", "soccer_league_db")
STATIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")
CATALOG = sqlfiles.load_catalog()


# ---------------------------------------------------------------- database helpers

def connect(db=True):
    return pymysql.connect(**DB, database=DB_NAME if db else None, autocommit=False)


def rows(cur, sql, params=None):
    cur.execute(sql, params)
    cols = [d[0] for d in cur.description] if cur.description else []
    return cols, [dict(zip(cols, r)) for r in cur.fetchall()]


def table(cur, sql, params=None):
    cols, data = rows(cur, sql, params)
    return dict(columns=cols, rows=data)


def create_views(conn):
    cur = conn.cursor()
    for key in ("goal_credit", "match_score"):
        cur.execute(CATALOG[key]["statements"][0])
    conn.commit()


def reset_database():
    """Rebuild from schema.sql + data.sql (exactly as `mysql < schema.sql; mysql < data.sql`)."""
    conn = connect(db=False)
    try:
        cur = conn.cursor()
        sqlfiles.run_script(cur, "schema.sql")
        sqlfiles.run_script(cur, "data.sql")
        conn.commit()
        conn.select_db(DB_NAME)
        create_views(conn)
    finally:
        conn.close()


def ensure_database():
    conn = connect(db=False)
    try:
        cur = conn.cursor()
        cur.execute("SHOW DATABASES LIKE %s", (DB_NAME,))
        exists = cur.fetchone() is not None
        has_data = False
        if exists:
            cur.execute("SELECT COUNT(*) FROM information_schema.tables WHERE table_schema=%s AND table_name='goal'",
                        (DB_NAME,))
            if cur.fetchone()[0]:
                cur.execute(f"SELECT COUNT(*) FROM {DB_NAME}.goal")
                has_data = cur.fetchone()[0] > 0
    finally:
        conn.close()
    if not has_data:
        print(f"Database {DB_NAME} missing or empty: loading schema.sql and data.sql ...")
        reset_database()
    else:
        conn = connect()
        create_views(conn)
        conn.close()


def catalog_meta(key):
    c = CATALOG[key]
    return {k: c[k] for k in ("key", "name", "qid", "reqs", "kind", "header", "description", "sql")}


def run_catalog(cur, key):
    """Run a single-SELECT block from queries.sql and return its table plus metadata."""
    c = CATALOG[key]
    out = table(cur, c["statements"][-1])
    out["meta"] = catalog_meta(key)
    return out


# ---------------------------------------------------------------- API handlers

def api_status(cur, _):
    counts = {}
    for t in ("team", "player", "matches", "goal", "referee", "venue", "plays", "match_referee", "player_position", "zip_area"):
        cur.execute(f"SELECT COUNT(*) FROM {t}")
        counts[t] = cur.fetchone()[0]
    _, st = rows(cur, "SELECT status, COUNT(*) n FROM matches GROUP BY status")
    cur.execute("SELECT VERSION()")
    version = cur.fetchone()[0]
    _, extra = rows(cur, """SELECT SUM(is_own_goal) own_goals, SUM(assist_num IS NOT NULL) assisted,
                                   (SELECT COUNT(*) FROM information_schema.triggers WHERE trigger_schema=DATABASE()) triggers,
                                   (SELECT COUNT(*) FROM information_schema.views WHERE table_schema=DATABASE()) views
                            FROM goal""")
    return dict(ok=True, db=DB_NAME, version=version, counts=counts,
                status={r["status"]: r["n"] for r in st}, **extra[0])


def api_catalog(cur, _):
    return [catalog_meta(k) for k in CATALOG]


def api_query(cur, key):
    if key not in CATALOG or len(CATALOG[key]["statements"]) != 1:
        raise KeyError(key)
    return run_catalog(cur, key)


def api_requirements(cur, _):
    return dict(data=reqs.DATA, queries=[dict(q, meta=catalog_meta(q["key"])) for q in reqs.QUERIES],
                lab=lab.describe())


def api_teams(cur, _):
    return table(cur, """SELECT t.team_num, t.team_name, t.neighborhood, t.year_joined,
                                COUNT(p.player_num) AS players
                         FROM team t LEFT JOIN player p ON p.team_num = t.team_num
                         GROUP BY t.team_num ORDER BY t.team_name""")


PLAYER_SQL = """SELECT p.player_num, p.team_num, t.team_name, p.first_name, p.last_name, p.d_o_b,
       TIMESTAMPDIFF(YEAR, p.d_o_b, CURDATE()) AS age, p.jersey_num,
       (SELECT GROUP_CONCAT(position_name ORDER BY FIELD(position_name,'goalkeeper','defender','midfielder','forward'))
          FROM player_position pp WHERE pp.player_num = p.player_num) AS positions,
       (SELECT COUNT(*) FROM plays pl WHERE pl.player_num = p.player_num) AS apps,
       (SELECT COALESCE(SUM(pl.is_starter),0) FROM plays pl WHERE pl.player_num = p.player_num) AS starts,
       (SELECT COALESCE(SUM(pl.minutes_played),0) FROM plays pl WHERE pl.player_num = p.player_num) AS minutes,
       (SELECT COUNT(*) FROM goal g WHERE g.scorer_num = p.player_num AND g.is_own_goal = FALSE) AS goals,
       (SELECT COUNT(*) FROM goal g WHERE g.assist_num = p.player_num) AS assists,
       (SELECT COUNT(*) FROM goal g WHERE g.scorer_num = p.player_num AND g.is_own_goal = TRUE) AS own_goals
FROM player p JOIN team t ON t.team_num = p.team_num"""


def api_team(cur, num):
    num = int(num)
    _, info = rows(cur, "SELECT * FROM team WHERE team_num = %s", (num,))
    if not info:
        raise KeyError(num)
    roster = table(cur, PLAYER_SQL + " WHERE p.team_num = %s ORDER BY p.jersey_num", (num,))
    name = info[0]["team_name"]
    q6 = run_catalog(cur, "team_top_scorers")
    q6["rows"] = [r for r in q6["rows"] if r["team_name"] == name]
    q7 = run_catalog(cur, "recent_team_matches")
    q7["rows"] = [r for r in q7["rows"] if r["team_name"] == name]
    q3 = run_catalog(cur, "league_table")
    pos = next((i + 1 for i, r in enumerate(q3["rows"]) if r["team_name"] == name), None)
    standing = next((r for r in q3["rows"] if r["team_name"] == name), None)
    matches = table(cur, """SELECT m.match_num, m.match_date, m.kickoff_time, m.status,
                                   ht.team_name home_team, aw.team_name away_team, v.venue_name,
                                   ms.home_goals, ms.away_goals, m.home_team_num = %s AS is_home
                            FROM matches m JOIN team ht ON ht.team_num=m.home_team_num
                            JOIN team aw ON aw.team_num=m.away_team_num JOIN venue v ON v.venue_num=m.venue_num
                            LEFT JOIN match_score ms ON ms.match_num=m.match_num
                            WHERE %s IN (m.home_team_num, m.away_team_num)
                            ORDER BY m.match_date, m.kickoff_time""", (num, num))
    return dict(team=info[0], position=pos, standing=standing, roster=roster, q6=q6, q7=q7,
                matches=matches, sql=dict(roster=PLAYER_SQL + "\nWHERE p.team_num = ?\nORDER BY p.jersey_num"))


MATCH_SQL = """SELECT m.match_num, m.match_date, m.kickoff_time, m.status, m.home_team_num, m.away_team_num,
       ht.team_name home_team, aw.team_name away_team, m.venue_num, v.venue_name, v.street, z.city, v.zip_code,
       v.capacity, ms.home_goals, ms.away_goals
FROM matches m JOIN team ht ON ht.team_num = m.home_team_num
JOIN team aw ON aw.team_num = m.away_team_num
JOIN venue v ON v.venue_num = m.venue_num JOIN zip_area z ON z.zip_code = v.zip_code
LEFT JOIN match_score ms ON ms.match_num = m.match_num"""


def api_matches(cur, _):
    return table(cur, MATCH_SQL + " ORDER BY m.match_date, m.kickoff_time, m.match_num")


def api_match(cur, num):
    num = int(num)
    _, m = rows(cur, MATCH_SQL + " WHERE m.match_num = %s", (num,))
    if not m:
        raise KeyError(num)
    goals_sql = """SELECT gc.goal_num, gc.minute, gc.is_own_goal, gc.credited_team_num,
       s.first_name scorer_first, s.last_name scorer_last, s.team_num scorer_team,
       a.first_name assist_first, a.last_name assist_last
FROM goal_credit gc JOIN player s ON s.player_num = gc.scorer_num
LEFT JOIN player a ON a.player_num = gc.assist_num
WHERE gc.match_num = %s ORDER BY gc.minute"""
    lineup_sql = """SELECT p.player_num, p.team_num, p.first_name, p.last_name, p.jersey_num, pl.is_starter, pl.minutes_played
FROM plays pl JOIN player p ON p.player_num = pl.player_num
WHERE pl.match_num = %s ORDER BY pl.is_starter DESC, p.jersey_num"""
    ref_sql = """SELECT r.referee_num, r.first_name, r.last_name, r.cert_level, mr.role
FROM match_referee mr JOIN referee r ON r.referee_num = mr.referee_num
WHERE mr.match_num = %s ORDER BY mr.role = 'center' DESC, r.last_name"""
    return dict(match=m[0], goals=table(cur, goals_sql, (num,)), lineup=table(cur, lineup_sql, (num,)),
                referees=table(cur, ref_sql, (num,)),
                sql=dict(goals=goals_sql.replace("%s", "?"), lineup=lineup_sql.replace("%s", "?"),
                         referees=ref_sql.replace("%s", "?")))


def api_players(cur, _):
    out = table(cur, PLAYER_SQL + " ORDER BY t.team_name, p.jersey_num")
    out["sql"] = PLAYER_SQL
    return out


def api_referees(cur, _):
    sql = """SELECT r.referee_num, r.first_name, r.last_name, r.phone, r.cert_level,
       COUNT(mr.match_num) AS assigned,
       COALESCE(SUM(m.status = 'played'), 0) AS worked,
       COALESCE(SUM(mr.role = 'center'), 0) AS as_center,
       COALESCE(SUM(mr.role = 'assistant'), 0) AS as_assistant
FROM referee r LEFT JOIN match_referee mr ON mr.referee_num = r.referee_num
LEFT JOIN matches m ON m.match_num = mr.match_num
GROUP BY r.referee_num ORDER BY worked DESC, r.last_name"""
    out = table(cur, sql)
    out["sql"] = sql
    return out


def api_venues(cur, _):
    sql = """SELECT v.venue_num, v.venue_name, v.street, z.city, v.zip_code, v.capacity,
       COUNT(m.match_num) AS matches,
       COALESCE(SUM(m.status = 'played'), 0) AS played,
       COALESCE(SUM(m.status = 'scheduled'), 0) AS scheduled
FROM venue v JOIN zip_area z ON z.zip_code = v.zip_code
LEFT JOIN matches m ON m.venue_num = v.venue_num
GROUP BY v.venue_num ORDER BY v.venue_num"""
    out = table(cur, sql)
    out["sql"] = sql
    return out


def api_lab_run(conn, test_id):
    tests = lab.TESTS if test_id == "all" else [t for t in lab.TESTS if t["id"] == test_id]
    if not tests:
        raise KeyError(test_id)
    return [lab.run(conn, t) for t in tests]


# ---- Q10: remove a team (parameterized copy of the TEAM REMOVAL block in queries.sql)

Q10_COUNTS = """SELECT
  (SELECT COUNT(*) FROM player WHERE team_num = %(t)s) AS players,
  (SELECT COUNT(*) FROM player_position pp JOIN player p ON p.player_num = pp.player_num WHERE p.team_num = %(t)s) AS positions,
  (SELECT COUNT(*) FROM matches WHERE home_team_num = %(t)s OR away_team_num = %(t)s) AS matches,
  (SELECT COUNT(*) FROM plays pl JOIN matches m ON m.match_num = pl.match_num WHERE %(t)s IN (m.home_team_num, m.away_team_num)) AS appearances,
  (SELECT COUNT(*) FROM goal g JOIN matches m ON m.match_num = g.match_num WHERE %(t)s IN (m.home_team_num, m.away_team_num)) AS goals,
  (SELECT COUNT(*) FROM match_referee mr JOIN matches m ON m.match_num = mr.match_num WHERE %(t)s IN (m.home_team_num, m.away_team_num)) AS referee_assignments,
  (SELECT COUNT(*) FROM team) AS teams_in_league"""
Q10_STEPS = [
    "DELETE FROM matches\nWHERE home_team_num = %(t)s OR away_team_num = %(t)s",
    "DELETE FROM team\nWHERE team_num = %(t)s",
]


def api_remove_team(conn, body):
    t = int(body.get("team_num", 8))
    commit = bool(body.get("commit", False))
    cur = conn.cursor()
    conn.begin()
    try:
        _, before = rows(cur, Q10_COUNTS, dict(t=t))
        log = []
        for s in Q10_STEPS:
            n = cur.execute(s, dict(t=t))
            log.append(dict(sql=s.replace("%(t)s", str(t)), affected=n))
        _, after = rows(cur, Q10_COUNTS, dict(t=t))
        table_after = run_catalog(cur, "league_table")
        if commit:
            conn.commit()
        else:
            conn.rollback()
    except Exception:
        conn.rollback()
        raise
    return dict(team_num=t, committed=commit, before=before[0], after=after[0], steps=log,
                league_table_inside_txn=table_after, source=catalog_meta("team_removal"))


# ---- Q11: relocate a match (parameterized copy of the MATCH RELOCATION block)

Q11_UPDATE = """UPDATE matches m
LEFT JOIN matches c
  ON c.venue_num = %(to)s
  AND c.match_date = m.match_date
  AND c.kickoff_time = m.kickoff_time
SET m.venue_num = %(to)s
WHERE m.match_num = %(m)s
  AND m.status = 'scheduled'
  AND m.venue_num = %(frm)s
  AND c.match_num IS NULL"""


def api_relocate(conn, body):
    m, to = int(body["match_num"]), int(body["venue_num"])
    cur = conn.cursor()
    conn.begin()
    try:
        _, cur_row = rows(cur, MATCH_SQL + " WHERE m.match_num = %s", (m,))
        if not cur_row:
            raise KeyError(m)
        before = cur_row[0]
        frm = before["venue_num"]
        _, conflict = rows(cur, """SELECT c.match_num, ht.team_name home_team, aw.team_name away_team
                                   FROM matches c JOIN matches m ON m.match_num = %s
                                   JOIN team ht ON ht.team_num = c.home_team_num JOIN team aw ON aw.team_num = c.away_team_num
                                   WHERE c.venue_num = %s AND c.match_date = m.match_date AND c.kickoff_time = m.kickoff_time""",
                           (m, to))
        n = cur.execute(Q11_UPDATE, dict(m=m, to=to, frm=frm))
        _, after = rows(cur, MATCH_SQL + " WHERE m.match_num = %s", (m,))
        conn.commit()
    except Exception:
        conn.rollback()
        raise
    if n:
        reason = "Moved. The venue was free at that date and kickoff time."
    elif before["status"] != "scheduled":
        reason = f"Not moved: the match is {before['status']}, only scheduled matches can be relocated."
    elif frm == to:
        reason = "Not moved: the match is already at that venue."
    elif conflict:
        c = conflict[0]
        reason = f"Not moved: venue is busy with match {c['match_num']} ({c['home_team']} vs {c['away_team']}) at that time."
    else:
        reason = "Not moved."
    sql = Q11_UPDATE.replace("%(to)s", str(to)).replace("%(m)s", str(m)).replace("%(frm)s", str(frm))
    return dict(moved=bool(n), affected=n, reason=reason, before=before, after=after[0], conflict=conflict,
                sql=sql, source=catalog_meta("match_relocation"))


READ_ONLY = re.compile(r"^\s*(SELECT|WITH|SHOW|DESCRIBE|DESC|EXPLAIN)\b", re.I)


def api_sql(conn, body):
    sql = body.get("sql", "").strip().rstrip(";")
    if not READ_ONLY.match(sql):
        raise ValueError("The console is read-only: start with SELECT, WITH, SHOW, DESCRIBE or EXPLAIN.")
    cur = conn.cursor()
    cur.execute("START TRANSACTION READ ONLY")
    try:
        cur.execute(sql)
        cols = [d[0] for d in cur.description] if cur.description else []
        data = [dict(zip(cols, r)) for r in cur.fetchmany(500)]
    finally:
        conn.rollback()
    return dict(columns=cols, rows=data)


def api_schema(cur, _):
    """Live schema straight from information_schema: tables, columns, keys, checks, triggers."""
    _, cols = rows(cur, """SELECT table_name t, column_name c, column_type type, is_nullable nullable, column_key k
                           FROM information_schema.columns WHERE table_schema = DATABASE()
                           AND table_name IN (SELECT table_name FROM information_schema.tables
                                              WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE')
                           ORDER BY table_name, ordinal_position""")
    _, fks = rows(cur, """SELECT k.table_name t, k.column_name c, k.referenced_table_name rt, k.referenced_column_name rc,
                                 r.delete_rule on_delete
                          FROM information_schema.key_column_usage k
                          JOIN information_schema.referential_constraints r
                            ON r.constraint_schema = k.constraint_schema AND r.constraint_name = k.constraint_name
                          WHERE k.table_schema = DATABASE() AND k.referenced_table_name IS NOT NULL""")
    _, uniq = rows(cur, """SELECT tc.table_name t, tc.constraint_name name,
                                  GROUP_CONCAT(k.column_name ORDER BY k.ordinal_position) cols
                           FROM information_schema.table_constraints tc
                           JOIN information_schema.key_column_usage k
                             ON k.constraint_schema = tc.constraint_schema AND k.constraint_name = tc.constraint_name
                            AND k.table_name = tc.table_name
                           WHERE tc.table_schema = DATABASE() AND tc.constraint_type = 'UNIQUE'
                           GROUP BY tc.table_name, tc.constraint_name""")
    _, checks = rows(cur, """SELECT tc.table_name t, cc.check_clause clause
                             FROM information_schema.table_constraints tc
                             JOIN information_schema.check_constraints cc
                               ON cc.constraint_schema = tc.constraint_schema AND cc.constraint_name = tc.constraint_name
                             WHERE tc.table_schema = DATABASE() AND tc.constraint_type = 'CHECK'""")
    _, trig = rows(cur, """SELECT trigger_name name, event_object_table t, action_timing timing, event_manipulation event
                           FROM information_schema.triggers WHERE trigger_schema = DATABASE()""")
    _, counts = rows(cur, """SELECT table_name t FROM information_schema.tables
                             WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'""")
    sizes = {}
    for r in counts:
        cur.execute(f"SELECT COUNT(*) FROM `{r['t']}`")
        sizes[r["t"]] = cur.fetchone()[0]
    return dict(columns=cols, fks=fks, unique=uniq, checks=checks, triggers=trig, rows=sizes)


SEARCH_SQL = {
    "teams": """SELECT team_num, team_name, neighborhood, year_joined FROM team
WHERE team_name LIKE %(like)s OR neighborhood LIKE %(like)s
ORDER BY team_name LIMIT 8""",
    "players": """SELECT p.player_num, p.first_name, p.last_name, p.jersey_num, t.team_num, t.team_name,
       (SELECT GROUP_CONCAT(position_name) FROM player_position pp WHERE pp.player_num = p.player_num) AS positions
FROM player p JOIN team t ON t.team_num = p.team_num
WHERE CONCAT(p.first_name, ' ', p.last_name) LIKE %(like)s
   OR p.player_num = %(num)s OR p.jersey_num = %(num)s
   OR EXISTS (SELECT 1 FROM player_position pp WHERE pp.player_num = p.player_num AND pp.position_name LIKE %(prefix)s)
ORDER BY p.last_name, p.first_name LIMIT 12""",
    "referees": """SELECT referee_num, first_name, last_name, cert_level FROM referee
WHERE CONCAT(first_name, ' ', last_name) LIKE %(like)s OR referee_num = %(num)s
ORDER BY last_name LIMIT 8""",
    "venues": """SELECT v.venue_num, v.venue_name, v.street, z.city, v.zip_code FROM venue v
JOIN zip_area z ON z.zip_code = v.zip_code
WHERE v.venue_name LIKE %(like)s OR v.street LIKE %(like)s OR z.city LIKE %(like)s OR v.zip_code LIKE %(prefix)s
ORDER BY v.venue_name LIMIT 8""",
    "matches": """SELECT m.match_num, m.match_date, m.kickoff_time, m.status, ht.team_name home_team, aw.team_name away_team,
       ms.home_goals, ms.away_goals
FROM matches m JOIN team ht ON ht.team_num = m.home_team_num JOIN team aw ON aw.team_num = m.away_team_num
LEFT JOIN match_score ms ON ms.match_num = m.match_num
WHERE m.match_num = %(num)s
   OR (ht.team_name LIKE %(like)s AND aw.team_name LIKE %(like2)s)
   OR (ht.team_name LIKE %(like2)s AND aw.team_name LIKE %(like)s)
ORDER BY m.match_date LIMIT 6""",
}


def api_search(cur, q):
    """Search everything with parameterized LIKE patterns. 'lions v rovers' finds that fixture."""
    q = unquote(q or "").strip()
    if len(q) < 1:
        return dict(q=q, groups={}, sql=SEARCH_SQL)
    parts = re.split(r"\s+(?:vs?\.?|v|-)\s+", q, maxsplit=1, flags=re.I)
    like = f"%{parts[0]}%"
    like2 = f"%{parts[1]}%" if len(parts) > 1 else "%"
    params = dict(like=f"%{q}%", prefix=f"{q}%", num=int(q) if q.isdigit() else -1, like2=like2)
    groups = {}
    for key, sql in SEARCH_SQL.items():
        p = dict(params, like=like) if key == "matches" else params
        if key == "matches" and len(parts) == 1 and not q.isdigit():
            continue
        groups[key] = table(cur, sql, p)["rows"]
    return dict(q=q, groups=groups, sql=SEARCH_SQL)


def api_player(cur, num):
    num = int(num)
    _, info = rows(cur, PLAYER_SQL + " WHERE p.player_num = %s", (num,))
    if not info:
        raise KeyError(num)
    apps_sql = """SELECT m.match_num, m.match_date, ht.team_name home_team, aw.team_name away_team,
       ms.home_goals, ms.away_goals, pl.is_starter, pl.minutes_played,
       (SELECT COUNT(*) FROM goal g WHERE g.match_num = m.match_num AND g.scorer_num = pl.player_num AND g.is_own_goal = FALSE) AS goals,
       (SELECT COUNT(*) FROM goal g WHERE g.match_num = m.match_num AND g.assist_num = pl.player_num) AS assists,
       (SELECT COUNT(*) FROM goal g WHERE g.match_num = m.match_num AND g.scorer_num = pl.player_num AND g.is_own_goal = TRUE) AS own_goals
FROM plays pl JOIN matches m ON m.match_num = pl.match_num
JOIN team ht ON ht.team_num = m.home_team_num JOIN team aw ON aw.team_num = m.away_team_num
LEFT JOIN match_score ms ON ms.match_num = m.match_num
WHERE pl.player_num = %s ORDER BY m.match_date"""
    goals_sql = """SELECT g.goal_num, g.match_num, g.minute, g.is_own_goal, m.match_date,
       a.first_name assist_first, a.last_name assist_last, g.scorer_num = %s AS scored
FROM goal g JOIN matches m ON m.match_num = g.match_num
LEFT JOIN player a ON a.player_num = g.assist_num
WHERE g.scorer_num = %s OR g.assist_num = %s ORDER BY m.match_date, g.minute"""
    return dict(player=info[0], apps=table(cur, apps_sql, (num,)), goals=table(cur, goals_sql, (num, num, num)),
                sql=dict(apps=apps_sql.replace("%s", "?"), goals=goals_sql.replace("%s", "?")))


def api_referee(cur, num):
    num = int(num)
    _, info = rows(cur, "SELECT * FROM referee WHERE referee_num = %s", (num,))
    if not info:
        raise KeyError(num)
    sql = """SELECT m.match_num, m.match_date, m.kickoff_time, m.status, mr.role, v.venue_name,
       ht.team_name home_team, aw.team_name away_team, ms.home_goals, ms.away_goals
FROM match_referee mr JOIN matches m ON m.match_num = mr.match_num
JOIN team ht ON ht.team_num = m.home_team_num JOIN team aw ON aw.team_num = m.away_team_num
JOIN venue v ON v.venue_num = m.venue_num LEFT JOIN match_score ms ON ms.match_num = m.match_num
WHERE mr.referee_num = %s ORDER BY m.match_date"""
    return dict(referee=info[0], matches=table(cur, sql, (num,)), sql=sql.replace("%s", "?"))


GET_ROUTES = {
    "search": api_search, "player": api_player, "referee": api_referee,
    "schema": api_schema,
    "status": api_status, "catalog": api_catalog, "q": api_query, "requirements": api_requirements,
    "teams": api_teams, "team": api_team, "matches": api_matches, "match": api_match,
    "players": api_players, "referees": api_referees, "venues": api_venues,
}
POST_ROUTES = {"remove-team": api_remove_team, "relocate": api_relocate, "sql": api_sql}


# ---------------------------------------------------------------- HTTP plumbing

def to_json(o):
    if isinstance(o, datetime.timedelta):  # MySQL TIME
        s = int(o.total_seconds())
        return f"{s // 3600:02d}:{s % 3600 // 60:02d}"
    if isinstance(o, (datetime.date, datetime.datetime)):
        return o.isoformat()
    if isinstance(o, decimal.Decimal):
        return int(o) if o == int(o) else float(o)
    if isinstance(o, bytes):
        return o.decode()
    raise TypeError(type(o))


MIME = {".html": "text/html", ".js": "application/javascript", ".css": "text/css", ".svg": "image/svg+xml"}


class Handler(BaseHTTPRequestHandler):
    def log_message(self, fmt, *args):
        sys.stderr.write("  %s\n" % (fmt % args))

    def send(self, code, payload, ctype="application/json"):
        body = payload if isinstance(payload, bytes) else json.dumps(payload, default=to_json).encode()
        self.send_response(code)
        self.send_header("Content-Type", ctype + "; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def fail(self, e):
        if isinstance(e, KeyError):
            return self.send(404, dict(error=f"Not found: {e}"))
        if isinstance(e, pymysql.MySQLError):
            code, msg = (e.args + (None, None))[:2]
            return self.send(400, dict(error=str(msg), code=code))
        if isinstance(e, ValueError):
            return self.send(400, dict(error=str(e)))
        traceback.print_exc()
        return self.send(500, dict(error=str(e)))

    def do_GET(self):
        p = urlparse(self.path).path
        if p.startswith("/api/"):
            parts = p[5:].strip("/").split("/")
            fn = GET_ROUTES.get(parts[0])
            if not fn:
                return self.send(404, dict(error="unknown endpoint"))
            try:
                conn = connect()
                try:
                    return self.send(200, fn(conn.cursor(), parts[1] if len(parts) > 1 else None))
                finally:
                    conn.close()
            except Exception as e:
                return self.fail(e)
        # static files
        rel = "index.html" if p in ("/", "") else p.lstrip("/")
        full = os.path.normpath(os.path.join(STATIC, rel))
        if not full.startswith(STATIC) or not os.path.isfile(full):
            return self.send(404, b"not found", "text/plain")
        with open(full, "rb") as f:
            self.send(200, f.read(), MIME.get(os.path.splitext(full)[1], "application/octet-stream"))

    def do_POST(self):
        p = urlparse(self.path).path[5:].strip("/").split("/")
        length = int(self.headers.get("Content-Length") or 0)
        body = json.loads(self.rfile.read(length) or b"{}")
        try:
            if p[0] == "reset":
                reset_database()
                return self.send(200, dict(ok=True))
            conn = connect()
            try:
                if p[0] == "lab":
                    return self.send(200, api_lab_run(conn, p[1] if len(p) > 1 else "all"))
                fn = POST_ROUTES.get(p[0])
                if not fn:
                    return self.send(404, dict(error="unknown endpoint"))
                return self.send(200, fn(conn, body))
            finally:
                conn.close()
        except Exception as e:
            return self.fail(e)


def main():
    if "--reset" in sys.argv:
        reset_database()
    try:
        ensure_database()
    except pymysql.MySQLError as e:
        print(f"\nCould not connect to MySQL at {DB['host']}:{DB['port']} as {DB['user']}: {e}")
        print("Set DB_HOST / DB_USER / DB_PASSWORD, or start MySQL with: docker compose -f app/docker-compose.yml up -d\n")
        sys.exit(1)
    port = int(os.environ.get("PORT", "8000"))
    print(f"LCSL League Manager running on http://localhost:{port}  (database {DB_NAME})")
    server = ThreadingHTTPServer(("0.0.0.0", port), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
