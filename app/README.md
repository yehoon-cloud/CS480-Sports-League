# LCSL League Manager (front end)

A web front end for the CS 480 Sports League database. It runs the project's own
`schema.sql`, `data.sql` and `queries.sql` against MySQL 8 and shows every
requirement (R1–R14, Q1–Q11) working live.

## Run it

1. **Have MySQL 8 running.** Either your local install (`brew services start mysql`)
   or the bundled container: `docker compose -f app/docker-compose.yml up -d`
2. **Start the app** from the repo root:

   ```bash
   ./app/run.sh                  # creates app/.venv, installs PyMySQL, starts the server
   # or: pip install -r app/requirements.txt && python app/server.py
   ```
3. Open **http://localhost:8000**

If `soccer_league_db` is missing or empty, the server loads `schema.sql` and `data.sql`
itself (triggers included). `python app/server.py --reset` reloads them at any time,
as does the **Reset database** button on the Operations page.

Connection settings (environment variables): `DB_HOST` (127.0.0.1), `DB_PORT` (3306),
`DB_USER` (root), `DB_PASSWORD` (empty), `DB_NAME` (soccer_league_db), `PORT` (8000).
Example: `DB_PASSWORD=secret ./app/run.sh`

## What's in it

| Page | Shows | Requirements |
|---|---|---|
| Search (press `/` or Ctrl+K anywhere) | Finds teams, players (by name, shirt number or position), referees, venues (name, street, ZIP) and fixtures (“lions v rovers”, “match 7”) with parameterized LIKE queries | — |
| Matchday | Live stats, league table, next fixtures, top scorers, latest results | Q1, Q2, Q3, Q6 |
| Schedule | Upcoming matches by matchday (filter by team or venue), postponed match | Q1, R5, R9, R10 |
| Results + match page (filter by team, “x v y”, or result type) | Scores derived from goals, goal timeline with own goals and assists, line-ups with minutes, referee crew | Q2, R7, R11–R14 |
| Standings | League table with form, teams with 10+ goals | Q3, Q4 |
| Teams / team page (filter by name or neighborhood, sort by position, name, year or goals) | Squad with positions and jerseys, scorer ranking, two most recent matches | R1–R3, R8, Q6, Q7 |
| Players / player page | Register filterable by name, shirt number, team and position; never-scored list; 5+ appearances. Each player has a page with every appearance, minutes, goals and assists | Q8, R2, R3, R11, R13, R14 |
| Officials / referee page | Referee register filterable by name and certification, workload chart, and a page per referee listing every assignment and role | Q5, R6, R12 |
| Venues | Venues with city via zip_area, unused venue | Q9, R4, R10 |
| Operations | Remove a team (simulate with ROLLBACK or COMMIT), relocate a match only if the venue is free | Q10, Q11 |
| Integrity Lab | 25 attempts to break R1–R14; each is rejected by MySQL (all rolled back) | R1–R14 |
| Schema | Tables, keys, checks, triggers and delete rules read live from information_schema | all |
| Requirements | Traceability: each requirement → schema object → SQL → page | all |
| SQL Console | Read-only SQL (START TRANSACTION READ ONLY) | — |

Every panel has a **`</> SQL`** button showing the exact query behind it. Report queries
are loaded verbatim from `queries.sql` at startup (`app/sqlfiles.py`), so the UI and the
submitted SQL cannot drift apart. Q10 and Q11 are parameterized copies of the same blocks.

**Presenting:** press **/** to search, **T** for the 13-step demo tour (arrow keys to move) and **P** for
presenter mode (larger type).

## Files

- `server.py`: HTTP server + JSON API (Python standard library + PyMySQL)
- `sqlfiles.py`: runs `.sql` scripts (handles `DELIMITER //`) and parses `queries.sql`
- `lab.py`: Integrity Lab test cases
- `requirements.py`: requirement → implementation map
- `static/`: the front end (plain HTML/CSS/JS, no build step)
