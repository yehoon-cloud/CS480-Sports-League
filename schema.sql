
-- CS 480 Term Project, Deliverable 3
-- Lakeshore Community Soccer League (LCSL)
-- Database Schema

-- Table count: 6 entity sets + 1 multivalued attribute + 2 M:N relationships + 1 normalization table = 10 tables

DROP DATABASE IF EXISTS soccer_league_db;
CREATE DATABASE soccer_league_db;
USE soccer_league_db;


-- TEAM:
-- Entity set TEAM (R1)
CREATE TABLE team (
  team_num      INT          NOT NULL,
  team_name     VARCHAR(60)  NOT NULL,
  neighborhood  VARCHAR(60)  NOT NULL,
  year_joined   INT     NOT NULL,
  PRIMARY KEY (team_num),
  UNIQUE (team_name),
  CHECK (year_joined > 0 AND year_joined <= 2026)
);

-- PLAYER:
-- Entity set PLAYER (R2)
-- Relationship "has" (R8): each player belongs to one team
CREATE TABLE player (
  player_num   INT              NOT NULL,
  team_num     INT              NOT NULL,
  first_name   VARCHAR(40)      NOT NULL,
  last_name    VARCHAR(40)      NOT NULL,
  d_o_b        DATE             NOT NULL,
  jersey_num   INT              NOT NULL,
  PRIMARY KEY (player_num),
  UNIQUE (team_num, jersey_num),  -- ensures jersey numbers are unique within each team
  FOREIGN KEY (team_num) REFERENCES team (team_num)
    ON DELETE CASCADE, -- deletes a team's players when the team is deleted
    CHECK (jersey_num BETWEEN 1 AND 99)
);

-- PLAYER_POSITION:
-- Multivalued attribute PLAYER.position (R3)
CREATE TABLE player_position (
  player_num     INT           NOT NULL,
  position_name  VARCHAR(20)   NOT NULL,  
  PRIMARY KEY (player_num, position_name), -- prevents duplicate positions for a player
  FOREIGN KEY (player_num) REFERENCES player (player_num)
    ON DELETE CASCADE, -- deletes a player's positions when the player is deleted
  CHECK (position_name IN ('goalkeeper', 'defender', 'midfielder', 'forward'))
);


-- ZIP_AREA:
-- Additional table for normalization
-- Separates city from VENUE to avoid storing the same city multiple times for venues that share a ZIP code
CREATE TABLE zip_area (
  zip_code  CHAR(5)      NOT NULL,
  city      VARCHAR(60)  NOT NULL,
  PRIMARY KEY (zip_code)
);

-- VENUE:
-- Entity set VENUE (R4)
-- The address consists of street, zip code, and city
-- The city is stored in the zip_area table
CREATE TABLE venue (
  venue_num   INT           NOT NULL,
  venue_name  VARCHAR(60)   NOT NULL,
  street      VARCHAR(100)  NOT NULL,
  zip_code    CHAR(5)       NOT NULL,
  capacity    INT           NOT NULL,
  PRIMARY KEY (venue_num),
  UNIQUE (venue_name),
  FOREIGN KEY (zip_code) REFERENCES zip_area (zip_code)
    ON DELETE RESTRICT, -- prevents a ZIP code from being deleted if a venue uses it
  CHECK (capacity > 0)
);

-- MATCHES:
-- Entity set MATCH (R5)
-- Relationship "home_team" (R9): each match has one home team
-- Relationship "away_team" (R9): each match has one away team
-- Relationship "assigned_to" (R10): each match is assigned to one venue
CREATE TABLE matches (
  match_num      INT            NOT NULL,
  match_date     DATE           NOT NULL,
  kickoff_time   TIME           NOT NULL,
  status         VARCHAR (20)   NOT NULL DEFAULT 'scheduled',
  home_team_num  INT            NOT NULL,
  away_team_num  INT            NOT NULL,
  venue_num      INT            NOT NULL,
  PRIMARY KEY (match_num),
  UNIQUE (home_team_num, away_team_num), -- ensures teams meet at most once with the same home team and away team
  UNIQUE (venue_num, match_date, kickoff_time), -- prevents two matches from being scheduled at the same venue on the same date and time
  FOREIGN KEY (home_team_num) REFERENCES team (team_num)
    ON DELETE RESTRICT, -- prevents a team from being deleted if it is the home team in a match
  FOREIGN KEY (away_team_num) REFERENCES team (team_num)
    ON DELETE RESTRICT, -- prevents a team from being deleted if it is the away team in a match
  FOREIGN KEY (venue_num) REFERENCES venue (venue_num)
    ON DELETE RESTRICT, -- prevents a venue from being deleted if a match is assigned to it
  CHECK (home_team_num <> away_team_num), -- prevents a team from playing against itself
  CHECK (status = 'scheduled' OR status = 'played' OR status = 'postponed')
);

-- REFEREE:
-- Entity set REFEREE (R6)
CREATE TABLE referee (
  referee_num  INT          NOT NULL,
  first_name   VARCHAR(40)  NOT NULL,
  last_name    VARCHAR(40)  NOT NULL,
  phone        VARCHAR(20)  NOT NULL,
  cert_level   INT          NOT NULL,
  PRIMARY KEY (referee_num),
  CHECK (cert_level BETWEEN 1 AND 3)
);

--MATCH_REFEREE:
-- Relationship "referees" (R12)
-- Each match has one to three referees
-- Each match has exactly one center referee
CREATE TABLE match_referee (
  match_num    INT          NOT NULL,
  referee_num  INT          NOT NULL,
  role         VARCHAR(20)  NOT NULL,
  PRIMARY KEY (match_num, referee_num), -- prevents a referee from being assigned to the same match more than once
  FOREIGN KEY (match_num) REFERENCES matches (match_num)
    ON DELETE CASCADE, -- deletes a match's referee assignments when the match is deleted
  FOREIGN KEY (referee_num) REFERENCES referee (referee_num)
    ON DELETE RESTRICT, -- prevents a referee from being deleted if assigned to a match
  CHECK (role = 'center' OR role = 'assistant')
);


-- PLAYS:
-- Table representing the relationship "plays" (R11)
-- Each player can play in multiple matches
-- Each match can have multiple players
-- Each participating player must belong to either the home team pr the away team of the match
CREATE TABLE plays (
  player_num      INT               NOT NULL,
  match_num       INT               NOT NULL,
  is_starter      BOOLEAN           NOT NULL,
  minutes_played  INT               NOT NULL,
  PRIMARY KEY (player_num, match_num), -- prevents a player from being recorded more than once for the same match
  FOREIGN KEY (player_num) REFERENCES player (player_num)
    ON DELETE CASCADE, -- deletes a player's participation records when the player is deleted
  FOREIGN KEY (match_num) REFERENCES matches (match_num)
    ON DELETE CASCADE, -- deletes a match's player participation records when the match is deleted
  CHECK (is_starter = TRUE OR is_starter = FALSE),  
  CHECK (minutes_played BETWEEN 1 AND 120)
);

-- GOAL:
-- Entity set GOAL (R7)
-- Relationship "scored_in": each goal is scored in one match
-- Relationship "scored_by" (R13): each goal is scored by one player
-- Relationship "assisted_by" (R14): each goal can be assisted by one player
CREATE TABLE goal (
  goal_num     INT               NOT NULL,
  match_num    INT               NOT NULL,
  scorer_num   INT               NOT NULL,
  assist_num   INT               NULL,
  minute       INT               NOT NULL,
  is_own_goal  BOOLEAN           NOT NULL DEFAULT FALSE,
  PRIMARY KEY (goal_num),
  FOREIGN KEY (match_num) REFERENCES matches (match_num)
    ON DELETE CASCADE, -- deletes a match's goals when the match is deleted
  FOREIGN KEY (scorer_num) REFERENCES player (player_num)
    ON DELETE RESTRICT, -- prevents a player from being deleted if the player has scored a goal
  FOREIGN KEY (assist_num) REFERENCES player (player_num)
    ON DELETE SET NULL, -- sets assist_num to NULL when the assisting player is deleted    
  CHECK (minute BETWEEN 1 AND 120),
  CHECK (is_own_goal = TRUE OR is_own_goal = FALSE)
);

