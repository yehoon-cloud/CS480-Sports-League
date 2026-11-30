
-- CS 480 Term Project, Deliverable 4
-- Lakeshore Community Soccer League (LCSL)
-- Database Queries

USE soccer_league_db;


-- GOAL_CREDIT:
-- View for R7, R13: determines which team receives credit for each goal
-- Credits own goals to the opposing team
-- Query type: CREATE VIEW
-- Joins goals, player, and matches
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
JOIN player p ON p.player_num = g.scorer_num
JOIN matches m ON m.match_num = g.match_num;



-- MATCH_SCORE:
-- View for R7, R9, R13: determines the final score of each played match
-- Uses the goal_credit view to account for own goals
-- Includes matches in which no goals were scored
-- Query type: CREATE VIEW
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


-- UPCOMING MATCHES:
-- Query for Q1 (R5, R9, R10): lists upcoming matches
-- Displays the date, kickoff time, home team, away team, and venue
-- Orders matches by date and kickoff time
-- Query type: JOIN of three or more tables (3 separate tables, 4 table references)
-- Joins matches, team, and venue, with the team table joined twice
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


-- FINAL MATCH SCORES:
-- Query for Q2 (R7, R9, R13): displays the final score of each played match
-- Uses the match_score view to retrieve the number of goals credited to each team
-- Orders matches by date and match number
-- Query type: JOIN (2 separate tables, 1 view)
-- Joins match_score, matches, and team, with the team table joined twice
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


-- LEAGUE TABLE:
-- Query for Q3 (R7, R9, R13): displays the league table
-- Displays matches played, wins, draws, losses, points, goals for, goals against, and goal difference
-- Awards three points for a win and one point for a draw
-- Orders teams by points and goal difference
-- Query type: CTE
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


-- TEAM GOAL TOTALS:
-- Query for Q4 (R7, R8, R13): lists teams that have scored at least ten goals
-- Uses the goal_credit view to account for own goals
-- Orders teams by their total number of goals
-- Query type: GROUP BY with HAVING
SELECT
  t.team_name,
  COUNT(*) AS goals
FROM goal_credit gc
JOIN team t ON t.team_num = gc.credited_team_num
GROUP BY t.team_num, t.team_name
HAVING COUNT(*) >= 10
ORDER BY goals DESC, t.team_name;


-- REFEREE MATCHES WORKED:
-- Query for Q5 (R12): lists referees who have worked at least three matches
-- Displays each referee's number, name, and total matches worked
-- Includes only played matches
-- Orders referees by their total number of matches worked
-- Query type: GROUP BY with HAVING and JOIN of three or more tables
-- Joins match_referee, referee, and matches
SELECT
  r.referee_num,
  r.first_name,
  r.last_name,
  COUNT(*) AS matches_worked
FROM match_referee mr
JOIN referee r ON r.referee_num = mr.referee_num
JOIN matches m ON m.match_num = mr.match_num
WHERE m.status = 'played'
GROUP BY r.referee_num, r.first_name, r.last_name
HAVING COUNT(*) >= 3
ORDER BY matches_worked DESC, r.last_name, r.first_name;


-- TEAM TOP SCORERS:
-- Query for Q6 (R8, R13): ranks players within each team by goals scored
-- Excludes own goals from each player's goal total
-- Includes players who have not scored
-- Orders players by team name and rank within their team
-- Query type: CTE, window function with PARTITION BY, and outer join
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


-- RECENT TEAM MATCHES:
-- Query for Q7 (R5, R9): lists the two most recent played matches of each team
-- Includes both home and away matches
-- Order matches by team name and recency
-- Query type: CTE and window function with PARTITION BY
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


-- PLAYERS WITHOUT GOALS:
-- QUERY for Q8 (R13): lists players who have never scored a goal for their team
-- Excludes own goals when determining whether a player has scored
-- Displays each player's number, name, and team name
-- Orders players by team name, last name, and first name
-- Query type: subquery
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


-- UNUSED VENUES:
-- Query for Q9 (R10): lists venues that have no matches assigned to them
-- Displays each venue's number, name, and capacity
-- Orders venues by venue number
-- Query type: outer join keeping unmatched rows
SELECT
  v.venue_num,
  v.venue_name,
  v.capacity
FROM venue v
LEFT JOIN matches m ON m.venue_num = v.venue_num
WHERE m.match_num IS NULL
ORDER BY v.venue_num;


-- TEAM REMOVAL:
-- Query for Q10 (R8, R9): removes a team from the league
-- Displays the number of players and matches before and after team 8 is removed
-- Deletes matches that involve team 8 before deleting the team
-- Uses ON DELETE CASCADE to remove the team's players
-- Uses ROLLBACK to retain the original sample data
-- Query type: TRANSACTION and DELETE through a foreign key

START TRANSACTION;

SELECT
  (SELECT COUNT(*) FROM player
   WHERE team_num = 8) AS players_before,
  (SELECT COUNT(*) FROM matches
   WHERE home_team_num = 8 OR away_team_num = 8) AS matches_before;

DELETE FROM matches
WHERE home_team_num = 8 OR away_team_num = 8;

DELETE FROM team
WHERE team_num = 8;

SELECT
  (SELECT COUNT(*) FROM player
   WHERE team_num = 8) AS players_after,
  (SELECT COUNT(*) FROM matches
   WHERE home_team_num = 8 OR away_team_num = 8) AS matches_after;

ROLLBACK;


-- MATCH RELOCATION:
-- Query for Q11 (R10): moves a scheduled match to another venue
-- Checks whether venue 4 is available at the date and kickoff time of match 49
-- Moves match 49 from venue 1 to venue 4 only if venue 4 is available
-- Displays the venue of match 49 before and after the relocation
-- Uses COMMIT to save the venue change permanently
-- Query type: TRANSACTION and UPDATE through a foreign key
START TRANSACTION;

SELECT match_num, venue_num AS venue_before
FROM matches
WHERE match_num = 49;

UPDATE matches m
LEFT JOIN matches c
  ON c.venue_num = 4
  AND c.match_date = m.match_date
  AND c.kickoff_time = m.kickoff_time

SET m.venue_num = 4

WHERE m.match_num = 49
  AND m.status = 'scheduled'
  AND m.venue_num = 1
  AND c.match_num IS NULL;

SELECT match_num, venue_num AS venue_after
FROM matches
WHERE match_num = 49;

COMMIT;


-- PLAYER MATCH STATISTICS:
-- Query for R8, R11: lists players who have played in at least five matches
-- Displays each player's number, name, team name, total appearances, starts, and minutes played
-- Orders players by their total minutes played
-- Query type: GROUP BY with HAVING and JOIN of three or more tables (3 separate tables)
-- Joins plays, player, and team
SELECT
  p.player_num,
  p.first_name,
  p.last_name,
  t.team_name,
  COUNT(*) AS appearances,
  SUM(pl.is_starter) AS starts,
  SUM(pl.minutes_played) AS total_minutes
FROM plays pl
JOIN player p ON p.player_num = pl.player_num
JOIN team t ON t.team_num = p.team_num
GROUP BY p.player_num, p.first_name, p.last_name, t.team_name
HAVING COUNT(*) >= 5
ORDER BY total_minutes DESC, p.last_name, p.first_name;
