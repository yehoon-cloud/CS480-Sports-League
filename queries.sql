-- =====================================================================
-- CS 480 Term Project, Deliverable 4: Queries
-- Lakeshore Community Soccer League (LCSL)
--
-- Run after schema.sql and data.sql:
--     mysql < queries.sql
--
-- Each query is labeled D4-n, with the requirement it answers from D1
-- (R-numbers) and the M1 query it implements (Q1 to Q11), where one exists.
--
-- Required query types: join of 3+ tables (D4-1, D4-4, D4-6, D4-7),
-- GROUP BY with HAVING (D4-4, D4-5, D4-12), subquery or CTE (D4-3, D4-6,
-- D4-7, D4-8), window function (D4-6, D4-7), outer join (D4-2, D4-6, D4-9),
-- DELETE through a foreign key (D4-10), CREATE VIEW (goal_credit,
-- match_score), transaction (D4-11).
-- =====================================================================

USE soccer_league_db;


-- ---------------------------------------------------------------------
-- View: credits each goal to the team it counts for.
-- An own goal counts for the opposing team (R7). Scores are never
-- stored; they are derived from this view (Q2).
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW goal_credit AS
SELECT
  g.goal_num,
  g.match_num,
  g.scorer_num,
  g.assist_num,
  g.minute,
  g.is_own_goal,
  CASE
    WHEN g.is_own_goal = TRUE THEN
      CASE WHEN p.team_num = m.home_team_num THEN m.away_team_num
           ELSE m.home_team_num END
    ELSE p.team_num
  END AS credited_team_num
FROM goal g
JOIN player  p ON p.player_num = g.scorer_num
JOIN matches m ON m.match_num  = g.match_num;


-- ---------------------------------------------------------------------
-- View: goals for each played match, by side. A 0-0 match keeps its row.
-- ---------------------------------------------------------------------
CREATE OR REPLACE VIEW match_score AS
SELECT
  m.match_num,
  m.home_team_num,
  m.away_team_num,
  COUNT(CASE WHEN gc.credited_team_num = m.home_team_num THEN 1 END) AS home_goals,
  COUNT(CASE WHEN gc.credited_team_num = m.away_team_num THEN 1 END) AS away_goals
FROM matches m
LEFT JOIN goal_credit gc ON gc.match_num = m.match_num
WHERE m.status = 'played'
GROUP BY m.match_num, m.home_team_num, m.away_team_num;


-- ---------------------------------------------------------------------
-- D4-1 (R5, R9, R10; M1 Q1): upcoming matches, soonest first, with
-- home team, away team, and venue name.
-- Type: join of 4 tables.
-- ---------------------------------------------------------------------
SELECT
  m.match_num,
  m.match_date,
  m.kickoff_time,
  ht.team_name AS home_team,
  aw.team_name AS away_team,
  v.venue_name
FROM matches m
JOIN team  ht ON ht.team_num = m.home_team_num
JOIN team  aw ON aw.team_num = m.away_team_num
JOIN venue v  ON v.venue_num = m.venue_num
WHERE m.status = 'scheduled'
ORDER BY m.match_date, m.kickoff_time, m.match_num;
-- Result: run and paste the first rows here.


-- ---------------------------------------------------------------------
-- D4-2 (R7, R9, R13; M1 Q2): final score of every played match, as
-- home goals against away goals, counted from the goals.
-- Type: join of 4 tables, using the match_score view.
-- ---------------------------------------------------------------------
SELECT
  m.match_num,
  m.match_date,
  ht.team_name AS home_team,
  aw.team_name AS away_team,
  ms.home_goals,
  ms.away_goals
FROM match_score ms
JOIN matches m ON m.match_num = ms.match_num
JOIN team ht   ON ht.team_num = m.home_team_num
JOIN team aw   ON aw.team_num = m.away_team_num
ORDER BY m.match_date, m.match_num;
-- Result: run and paste the first rows here.


-- ---------------------------------------------------------------------
-- D4-3 (R5, R7, R9, R13; M1 Q3): league table. Three points for a win,
-- one for a draw, ranked by points, then goal difference.
-- Type: CTE, UNION ALL, GROUP BY, aggregate, join of 2 tables.
-- ---------------------------------------------------------------------
WITH team_results AS (
  -- One row per team per played match: goals for and against.
  SELECT home_team_num AS team_num, home_goals AS gf, away_goals AS ga FROM match_score
  UNION ALL
  SELECT away_team_num, away_goals, home_goals FROM match_score
)
SELECT
  t.team_name,
  COUNT(*)                    AS played,
  SUM(r.gf > r.ga)            AS wins,
  SUM(r.gf = r.ga)            AS draws,
  SUM(r.gf < r.ga)            AS losses,
  3 * SUM(r.gf > r.ga) + SUM(r.gf = r.ga) AS points,
  SUM(r.gf)                   AS goals_for,
  SUM(r.ga)                   AS goals_against,
  SUM(r.gf) - SUM(r.ga)       AS goal_difference
FROM team_results r
JOIN team t ON t.team_num = r.team_num
GROUP BY t.team_num, t.team_name
ORDER BY points DESC, goal_difference DESC, t.team_name;
-- Result: run and paste the table here.


-- ---------------------------------------------------------------------
-- D4-4 (R7, R8, R13; M1 Q4): teams that have scored at least 10 goals,
-- with their totals.
-- Type: join of 3 tables (goal_credit, team), GROUP BY with HAVING.
-- ---------------------------------------------------------------------
SELECT
  t.team_name,
  COUNT(*) AS goals
FROM goal_credit gc
JOIN team t ON t.team_num = gc.credited_team_num
GROUP BY t.team_num, t.team_name
HAVING COUNT(*) >= 10
ORDER BY goals DESC, t.team_name;
-- Result: run and paste the rows here.


-- ---------------------------------------------------------------------
-- D4-5 (R12; M1 Q5): referees who have worked at least 3 matches,
-- with the count.
-- Type: GROUP BY with HAVING, join of 2 tables.
-- ---------------------------------------------------------------------
SELECT
  r.referee_num,
  r.first_name,
  r.last_name,
  COUNT(*) AS matches_worked
FROM match_referee mr
JOIN referee r ON r.referee_num = mr.referee_num
GROUP BY r.referee_num, r.first_name, r.last_name
HAVING COUNT(*) >= 3
ORDER BY matches_worked DESC, r.last_name, r.first_name;
-- Result: run and paste the rows here.


-- ---------------------------------------------------------------------
-- D4-6 (R8, R13; M1 Q6): each team's players ranked by goals scored,
-- so each team's top scorer has rank 1. Own goals do not count for the
-- scorer. Players with no goals are included with 0.
-- Type: CTE, outer join, window function with PARTITION BY, join of 3 tables.
-- ---------------------------------------------------------------------
WITH player_goals AS (
  SELECT
    p.team_num,
    p.player_num,
    p.first_name,
    p.last_name,
    COUNT(gc.goal_num) AS goals
  FROM player p
  LEFT JOIN goal_credit gc
    ON gc.scorer_num = p.player_num
   AND gc.is_own_goal = FALSE
  GROUP BY p.team_num, p.player_num, p.first_name, p.last_name
)
SELECT
  t.team_name,
  pg.first_name,
  pg.last_name,
  pg.goals,
  RANK() OVER (PARTITION BY pg.team_num ORDER BY pg.goals DESC) AS rank_in_team
FROM player_goals pg
JOIN team t ON t.team_num = pg.team_num
ORDER BY t.team_name, rank_in_team, pg.last_name;
-- Result: run and paste the first rows here.


-- ---------------------------------------------------------------------
-- D4-7 (R5, R9; M1 Q7): the two most recent played matches of each team,
-- home or away.
-- Type: two CTEs, UNION ALL, window function with PARTITION BY,
-- join of 3 tables.
-- ---------------------------------------------------------------------
WITH team_matches AS (
  SELECT home_team_num AS team_num, match_num, match_date, kickoff_time,
         away_team_num AS opponent_num, 'home' AS side
  FROM matches
  WHERE status = 'played'
  UNION ALL
  SELECT away_team_num, match_num, match_date, kickoff_time,
         home_team_num, 'away'
  FROM matches
  WHERE status = 'played'
),
ranked AS (
  SELECT
    tm.*,
    ROW_NUMBER() OVER (PARTITION BY tm.team_num
                       ORDER BY tm.match_date DESC, tm.kickoff_time DESC) AS rn
  FROM team_matches tm
)
SELECT
  t.team_name,
  r.rn,
  r.match_num,
  r.match_date,
  r.side,
  o.team_name AS opponent
FROM ranked r
JOIN team t ON t.team_num = r.team_num
JOIN team o ON o.team_num = r.opponent_num
WHERE r.rn <= 2
ORDER BY t.team_name, r.rn;
-- Result: run and paste the rows here.


-- ---------------------------------------------------------------------
-- D4-8 (R13; M1 Q8): players who have never scored (no non-own goal).
-- Type: correlated subquery (NOT EXISTS), join of 2 tables.
-- ---------------------------------------------------------------------
SELECT
  p.player_num,
  p.first_name,
  p.last_name,
  t.team_name
FROM player p
JOIN team t ON t.team_num = p.team_num
WHERE NOT EXISTS (
  SELECT 1
  FROM goal g
  WHERE g.scorer_num = p.player_num
    AND g.is_own_goal = FALSE
)
ORDER BY t.team_name, p.last_name, p.first_name;
-- Result: run and paste the rows here.


-- ---------------------------------------------------------------------
-- D4-9 (R10; M1 Q9): venues that have never hosted a match.
-- Type: outer join keeping unmatched rows (LEFT JOIN ... IS NULL).
-- ---------------------------------------------------------------------
SELECT
  v.venue_num,
  v.venue_name,
  v.capacity
FROM venue v
LEFT JOIN matches m ON m.venue_num = v.venue_num
WHERE m.match_num IS NULL
ORDER BY v.venue_num;
-- Result: run and paste the rows here (empty if every venue has hosted a match).


-- ---------------------------------------------------------------------
-- D4-10 (R9, R11; foreign key rules): DELETE through a foreign key.
-- Deleting a postponed match cascades to its referee assignments
-- (match_referee has ON DELETE CASCADE). Shows the rows before and after.
-- Match 48 is postponed and has no goals, so it can be deleted.
-- ---------------------------------------------------------------------
SELECT 'before' AS stage, COUNT(*) AS referee_rows
FROM match_referee WHERE match_num = 48;

DELETE FROM matches WHERE match_num = 48 AND status = 'postponed';

SELECT 'after' AS stage, COUNT(*) AS referee_rows
FROM match_referee WHERE match_num = 48;
-- Result: run and paste the output here (expect 2 before, 0 after).


-- ---------------------------------------------------------------------
-- D4-11 (R10; M1 Q11): move a scheduled match to another venue, only if
-- that venue is free at the same date and kickoff time. Done in a
-- transaction so the check and the change are atomic.
-- Match 49 (2026-11-28 09:00, venue 1) moves to venue 4, which has no
-- match at that date and time.
-- ---------------------------------------------------------------------
START TRANSACTION;

SELECT COUNT(*) AS conflicts
FROM matches
WHERE venue_num = 4
  AND match_date = '2026-11-28'
  AND kickoff_time = '09:00:00';
-- If conflicts = 0, run the UPDATE below; otherwise ROLLBACK.

UPDATE matches
SET venue_num = 4
WHERE match_num = 49
  AND status = 'scheduled';

COMMIT;
-- Result: run and paste the output here.


-- ---------------------------------------------------------------------
-- D4-12 (R11; M1 supporting query for minutes): players with at least
-- 5 appearances, with total minutes and starts.
-- Type: join of 2 tables, GROUP BY with HAVING.
-- ---------------------------------------------------------------------
SELECT
  p.player_num,
  p.first_name,
  p.last_name,
  COUNT(*) AS appearances,
  SUM(pl.is_starter) AS starts,
  SUM(pl.minutes_played) AS total_minutes
FROM plays pl
JOIN player p ON p.player_num = pl.player_num
GROUP BY p.player_num, p.first_name, p.last_name
HAVING COUNT(*) >= 5
ORDER BY total_minutes DESC, p.last_name, p.first_name;
-- Result: run and paste the first rows here.
