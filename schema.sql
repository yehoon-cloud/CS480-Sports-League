-- =====================================================================
-- CS 480 Term Project, Deliverable 3: Schema
-- Lakeshore Community Soccer League (LCSL)
--
-- Target: MySQL 8.0 (InnoDB). Run from scratch with:
--     mysql < schema.sql
--     mysql < data.sql
--
-- Built from the D2 ER diagram and requirements R1 to R14 (D1).
-- Table count: 6 entity sets + 1 multivalued attribute + 2 M:N = 9 tables.
-- =====================================================================

DROP DATABASE IF EXISTS lcsl;
CREATE DATABASE lcsl CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
USE lcsl;

-- ---------------------------------------------------------------------
-- Entity set TEAM (R1)
-- ---------------------------------------------------------------------
CREATE TABLE team (
  team_num      INT          NOT NULL,
  team_name     VARCHAR(60)  NOT NULL,
  neighborhood  VARCHAR(60)  NOT NULL,
  year_joined   SMALLINT     NOT NULL,
  PRIMARY KEY (team_num),
  UNIQUE KEY uq_team_name (team_name),
  CHECK (year_joined BETWEEN 1900 AND 2100)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Entity set PLAYER (R2). "has" (TEAM 1:N PLAYER): FK on the N side.
-- Total on player (R8), so team_num is NOT NULL.
-- ---------------------------------------------------------------------
CREATE TABLE player (
  player_num   INT              NOT NULL,
  team_num     INT              NOT NULL,
  first_name   VARCHAR(40)      NOT NULL,
  last_name    VARCHAR(40)      NOT NULL,
  d_o_b        DATE             NOT NULL,
  jersey_num   TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (player_num),
  UNIQUE KEY uq_player_jersey (team_num, jersey_num),   -- R2: jersey used once per team
  CONSTRAINT fk_player_team FOREIGN KEY (team_num)
    REFERENCES team (team_num) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (jersey_num BETWEEN 1 AND 99)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Multivalued attribute PLAYER.position (R3): +1 table, one row per position.
-- Trigger below enforces the maximum of 3 positions per player.
-- ---------------------------------------------------------------------
CREATE TABLE player_position (
  player_num     INT NOT NULL,
  position_name  ENUM('goalkeeper', 'defender', 'midfielder', 'forward') NOT NULL,
  PRIMARY KEY (player_num, position_name),
  CONSTRAINT fk_position_player FOREIGN KEY (player_num)
    REFERENCES player (player_num) ON DELETE CASCADE ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Zip code lookup (3NF split out of VENUE): zip_code -> city is a
-- transitive dependency if city sits in venue, so it lives here instead.
-- ---------------------------------------------------------------------
CREATE TABLE zip_area (
  zip_code  CHAR(5)      NOT NULL,
  city      VARCHAR(60)  NOT NULL,
  PRIMARY KEY (zip_code),
  CHECK (zip_code REGEXP '^[0-9]{5}$')
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Entity set VENUE (R4). Address = street + zip_code; city is
-- reached through zip_area.
-- ---------------------------------------------------------------------
CREATE TABLE venue (
  venue_num   INT           NOT NULL,
  venue_name  VARCHAR(60)   NOT NULL,
  street      VARCHAR(100)  NOT NULL,
  zip_code    CHAR(5)       NOT NULL,
  capacity    INT UNSIGNED  NOT NULL,
  PRIMARY KEY (venue_num),
  UNIQUE KEY uq_venue_name (venue_name),
  CONSTRAINT fk_venue_zip FOREIGN KEY (zip_code)
    REFERENCES zip_area (zip_code) ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK (capacity > 0)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Entity set MATCH (R5). Named "matches" because MATCH is a reserved
-- word in MySQL. Relationships on this table:
--   assigned_to  VENUE 1:N MATCH  -> venue_num NOT NULL (R10, total on match)
--   home_team    TEAM  1:N MATCH  -> home_team_num NOT NULL (R9)
--   away_team    TEAM  1:N MATCH  -> away_team_num NOT NULL (R9)
-- Every pair of teams meets at most once as (home, away) (R9).
-- No field is double-booked: (venue, date, kickoff) is unique (R10).
-- ---------------------------------------------------------------------
CREATE TABLE matches (
  match_num      INT       NOT NULL,
  match_date     DATE      NOT NULL,
  kickoff_time   TIME      NOT NULL,
  status         ENUM('scheduled', 'played', 'postponed') NOT NULL DEFAULT 'scheduled',
  home_team_num  INT       NOT NULL,
  away_team_num  INT       NOT NULL,
  venue_num      INT       NOT NULL,
  PRIMARY KEY (match_num),
  UNIQUE KEY uq_match_pair (home_team_num, away_team_num),  -- R9: at most one match per ordered pair
  UNIQUE KEY uq_match_slot (venue_num, match_date, kickoff_time), -- R10: no double booking
  -- ON UPDATE RESTRICT: MySQL forbids cascading actions on columns used in a CHECK
  CONSTRAINT fk_match_home_team FOREIGN KEY (home_team_num)
    REFERENCES team (team_num) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_match_away_team FOREIGN KEY (away_team_num)
    REFERENCES team (team_num) ON DELETE RESTRICT ON UPDATE RESTRICT,
  CONSTRAINT fk_match_venue FOREIGN KEY (venue_num)
    REFERENCES venue (venue_num) ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK (home_team_num <> away_team_num)                   -- R9: a team never plays itself
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Entity set REFEREE (R6)
-- ---------------------------------------------------------------------
CREATE TABLE referee (
  referee_num  INT          NOT NULL,
  first_name   VARCHAR(40)  NOT NULL,
  last_name    VARCHAR(40)  NOT NULL,
  phone        VARCHAR(20)  NOT NULL,
  cert_level   TINYINT      NOT NULL,
  PRIMARY KEY (referee_num),
  CHECK (cert_level BETWEEN 1 AND 3)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- M:N "referees" (REFEREE x MATCH) with attribute role (R12).
-- Key = both FKs. The trigger trg_referee_limits enforces: 1 to 3
-- referees, at most 1 center, at most 2 assistants per match.
-- (A generated column + UNIQUE was tried for "one center", but MySQL
-- rejects ON DELETE CASCADE on a column a stored generated column uses.)
-- ---------------------------------------------------------------------
CREATE TABLE match_referee (
  match_num    INT NOT NULL,
  referee_num  INT NOT NULL,
  role         ENUM('center', 'assistant') NOT NULL,
  PRIMARY KEY (match_num, referee_num),
  CONSTRAINT fk_mr_match FOREIGN KEY (match_num)
    REFERENCES matches (match_num) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_mr_referee FOREIGN KEY (referee_num)
    REFERENCES referee (referee_num) ON DELETE RESTRICT ON UPDATE CASCADE
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- M:N "plays" (PLAYER x MATCH) with attributes is_starter and
-- minutes_played (R11). A player only appears for a team in the match
-- (enforced by trigger trg_plays_bi / trg_plays_bu).
-- ---------------------------------------------------------------------
CREATE TABLE plays (
  player_num      INT               NOT NULL,
  match_num       INT               NOT NULL,
  is_starter      BOOLEAN           NOT NULL,
  minutes_played  TINYINT UNSIGNED  NOT NULL,
  PRIMARY KEY (player_num, match_num),
  KEY idx_plays_match (match_num),
  CONSTRAINT fk_plays_player FOREIGN KEY (player_num)
    REFERENCES player (player_num) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_plays_match FOREIGN KEY (match_num)
    REFERENCES matches (match_num) ON DELETE CASCADE ON UPDATE CASCADE,
  CHECK (minutes_played BETWEEN 1 AND 120)
) ENGINE=InnoDB;

-- ---------------------------------------------------------------------
-- Entity set GOAL (R7) with relationships:
--   scored_in   MATCH  1:N GOAL  -> match_num NOT NULL (total on goal)
--   scored_by   PLAYER 1:N GOAL  -> scorer_num NOT NULL (total on goal)
--   assisted_by PLAYER 1:N GOAL  -> assist_num NULL (partial on both)
-- The team credited with a goal is derived, not stored: an own goal
-- counts for the opposing team (R7). Scorer's team must be in the match
-- (R13) and the assist must come from the scorer's team, not the
-- scorer (R14). Both are enforced by triggers.
-- ---------------------------------------------------------------------
CREATE TABLE goal (
  goal_num     INT               NOT NULL,
  match_num    INT               NOT NULL,
  scorer_num   INT               NOT NULL,
  assist_num   INT               NULL,
  minute       TINYINT UNSIGNED  NOT NULL,
  is_own_goal  BOOLEAN           NOT NULL DEFAULT FALSE,
  PRIMARY KEY (goal_num),
  KEY idx_goal_match (match_num),
  KEY idx_goal_scorer (scorer_num),
  KEY idx_goal_assist (assist_num),
  CONSTRAINT fk_goal_match FOREIGN KEY (match_num)
    REFERENCES matches (match_num) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT fk_goal_scorer FOREIGN KEY (scorer_num)
    REFERENCES player (player_num) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT fk_goal_assist FOREIGN KEY (assist_num)
    REFERENCES player (player_num) ON DELETE SET NULL ON UPDATE RESTRICT,
  CHECK (minute BETWEEN 1 AND 120)
  -- R14 "assist is never the scorer" is in trg_goal_bi / trg_goal_bu:
  -- MySQL does not allow a CHECK on a column that has ON DELETE SET NULL.
) ENGINE=InnoDB;

-- =====================================================================
-- Triggers for cross-table rules that a CHECK cannot express
-- =====================================================================
DELIMITER //

-- R3: at most 3 positions per player
CREATE TRIGGER trg_position_max3
BEFORE INSERT ON player_position
FOR EACH ROW
BEGIN
  IF (SELECT COUNT(*) FROM player_position WHERE player_num = NEW.player_num) >= 3 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'R3 violated: a player can have at most 3 positions';
  END IF;
END//

-- R12: at most 3 referees per match, exactly one center (at most one
-- can be inserted), at most 2 assistants
CREATE TRIGGER trg_referee_limits
BEFORE INSERT ON match_referee
FOR EACH ROW
BEGIN
  DECLARE n_total   INT DEFAULT 0;
  DECLARE n_assist  INT DEFAULT 0;
  DECLARE n_center  INT DEFAULT 0;
  SELECT COUNT(*),
         COALESCE(SUM(role = 'assistant'), 0),
         COALESCE(SUM(role = 'center'), 0)
    INTO n_total, n_assist, n_center
    FROM match_referee
   WHERE match_num = NEW.match_num;
  IF n_total >= 3 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'R12 violated: a match has at most 3 referees';
  END IF;
  IF NEW.role = 'assistant' AND n_assist >= 2 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'R12 violated: a match has at most 2 assistant referees';
  END IF;
  IF NEW.role = 'center' AND n_center >= 1 THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'R12 violated: a match has exactly one center referee';
  END IF;
END//

-- R11: a player who plays in a match belongs to the home or away team
CREATE TRIGGER trg_plays_bi
BEFORE INSERT ON plays
FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM player p
      JOIN matches m ON m.match_num = NEW.match_num
     WHERE p.player_num = NEW.player_num
       AND p.team_num IN (m.home_team_num, m.away_team_num)
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'R11 violated: player must belong to a team in this match';
  END IF;
END//

CREATE TRIGGER trg_plays_bu
BEFORE UPDATE ON plays
FOR EACH ROW
BEGIN
  IF NOT EXISTS (
    SELECT 1
      FROM player p
      JOIN matches m ON m.match_num = NEW.match_num
     WHERE p.player_num = NEW.player_num
       AND p.team_num IN (m.home_team_num, m.away_team_num)
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'R11 violated: player must belong to a team in this match';
  END IF;
END//

-- R13: the scorer plays for one of the two teams of the match.
-- R14: the assist comes from the scorer's team (never the scorer itself,
--      which the CHECK on goal already rules out).
CREATE TRIGGER trg_goal_bi
BEFORE INSERT ON goal
FOR EACH ROW
BEGIN
  DECLARE scorer_team INT;
  DECLARE assist_team INT;
  SELECT team_num INTO scorer_team FROM player WHERE player_num = NEW.scorer_num;
  IF NOT EXISTS (
    SELECT 1 FROM matches m
     WHERE m.match_num = NEW.match_num
       AND scorer_team IN (m.home_team_num, m.away_team_num)
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'R13 violated: scorer must play for a team in this match';
  END IF;
  IF NEW.assist_num IS NOT NULL THEN
    IF NEW.assist_num = NEW.scorer_num THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'R14 violated: the assist cannot be the scorer';
    END IF;
    SELECT team_num INTO assist_team FROM player WHERE player_num = NEW.assist_num;
    IF assist_team <> scorer_team THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'R14 violated: assist must come from the scorer team';
    END IF;
  END IF;
END//

CREATE TRIGGER trg_goal_bu
BEFORE UPDATE ON goal
FOR EACH ROW
BEGIN
  DECLARE scorer_team INT;
  DECLARE assist_team INT;
  SELECT team_num INTO scorer_team FROM player WHERE player_num = NEW.scorer_num;
  IF NOT EXISTS (
    SELECT 1 FROM matches m
     WHERE m.match_num = NEW.match_num
       AND scorer_team IN (m.home_team_num, m.away_team_num)
  ) THEN
    SIGNAL SQLSTATE '45000'
      SET MESSAGE_TEXT = 'R13 violated: scorer must play for a team in this match';
  END IF;
  IF NEW.assist_num IS NOT NULL THEN
    IF NEW.assist_num = NEW.scorer_num THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'R14 violated: the assist cannot be the scorer';
    END IF;
    SELECT team_num INTO assist_team FROM player WHERE player_num = NEW.assist_num;
    IF assist_team <> scorer_team THEN
      SIGNAL SQLSTATE '45000'
        SET MESSAGE_TEXT = 'R14 violated: assist must come from the scorer team';
    END IF;
  END IF;
END//

DELIMITER ;
