# D3: Schema and Data: Sports League (LCSL)

CS 480 Database Systems · Term Project · Milestone M3

Files: `schema.sql` (DDL and triggers) and `data.sql` (one sample season). Run from scratch with `mysql < schema.sql` then `mysql < data.sql`. Target: MySQL 8.0.

## 1. Table list with keys

Written in the lecture format: `table(columns)`, then PK and FK. In the diagram (section 3), bold column names are primary-key columns, and PK/FK tags are shown on the right.

- team(team_num, team_name, neighborhood, year_joined): PK team_num; UK team_name
- player(player_num, team_num, first_name, last_name, d_o_b, jersey_num): PK player_num; FK team_num -> team (CASCADE); UK (team_num, jersey_num)
- player_position(player_num, position_name): PK (player_num, position_name); FK player_num -> player (CASCADE)
- referee(referee_num, first_name, last_name, phone, cert_level): PK referee_num
- zip_area(zip_code, city): PK zip_code
- venue(venue_num, venue_name, street, zip_code, capacity): PK venue_num; UK venue_name; FK zip_code -> zip_area (RESTRICT)
- matches(match_num, match_date, kickoff_time, status, home_team_num, away_team_num, venue_num): PK match_num; FK home_team_num, away_team_num -> team (RESTRICT); FK venue_num -> venue (RESTRICT); UK (home_team_num, away_team_num); UK (venue_num, match_date, kickoff_time)
- match_referee(match_num, referee_num, role): PK (match_num, referee_num); FK match_num -> matches (CASCADE); FK referee_num -> referee (RESTRICT)
- plays(player_num, match_num, is_starter, minutes_played): PK (player_num, match_num); FK player_num -> player (CASCADE); FK match_num -> matches (CASCADE)
- goal(goal_num, match_num, scorer_num, assist_num, minute, is_own_goal): PK goal_num; FK match_num -> matches (CASCADE); FK scorer_num -> player (RESTRICT); FK assist_num -> player (SET NULL)

### Table-count statement

- Entity sets: 6 (team, player, venue, matches, referee, goal)
- Multivalued attribute player.position: +1 (player_position)
- M:N relationships: +2 (plays, match_referee)
- 1:N relationships (has, assigned_to, home_team, away_team, scored_in, scored_by, assisted_by): +0, foreign keys only
- Normalization split (zip_code -> city, see section 2): +1 (zip_area)

**Total: 6 + 1 + 2 + 1 = 10 tables.**

## 2. Normalization check (3NF, every table)

For each table: the table with its primary key, its functional dependencies, and the conclusion.

**team**(team_num, team_name, neighborhood, year_joined), PK team_num
- FDs: team_num -> team_name, neighborhood, year_joined; team_name -> team_num, neighborhood, year_joined (team_name is a unique key)
- Every left side is a superkey, so there are no partial or transitive dependencies. **3NF and BCNF.**

**player**(player_num, team_num, first_name, last_name, d_o_b, jersey_num), PK player_num
- FDs: player_num -> team_num, first_name, last_name, d_o_b, jersey_num; (team_num, jersey_num) -> player_num, first_name, last_name, d_o_b
- Non-key columns determine nothing else: jersey_num alone does not determine a name, and the team does not determine a player's name. **3NF and BCNF.**

**player_position**(player_num, position_name), PK (player_num, position_name)
- No FDs besides the key. There are no non-key columns, so there can be no partial or transitive dependencies. **3NF.**

**referee**(referee_num, first_name, last_name, phone, cert_level), PK referee_num
- FD: referee_num -> first_name, last_name, phone, cert_level
- Non-key columns do not determine each other. **3NF and BCNF.**

**zip_area**(zip_code, city), PK zip_code
- FD: zip_code -> city. The left side is the key. **3NF and BCNF.**

**venue**(venue_num, venue_name, street, zip_code, capacity), PK venue_num
- FDs: venue_num -> venue_name, street, zip_code, capacity; venue_name -> venue_num, street, zip_code, capacity (venue_name is a unique key)
- Non-key columns (street, zip_code, capacity) do not determine each other. **3NF and BCNF.**
- **Found and fixed:** in the first version, venue also held `city`, so zip_code -> city was a transitive dependency (zip_code is a non-key column that determines a non-key column). It was not in 3NF. I split it into `zip_area(zip_code, city)` and linked it with `venue.zip_code` as a foreign key. This is the only violation found.

**matches**(match_num, match_date, kickoff_time, status, home_team_num, away_team_num, venue_num), PK match_num
- FDs: match_num -> all other columns; (venue_num, match_date, kickoff_time) -> match_num; (home_team_num, away_team_num) -> match_num
- Every left side is a candidate key. Date, time, and status do not determine each other or the teams. **3NF and BCNF.**

**match_referee**(match_num, referee_num, role), PK (match_num, referee_num)
- FD: (match_num, referee_num) -> role
- The only non-key column depends on the full key. **3NF and BCNF.**

**plays**(player_num, match_num, is_starter, minutes_played), PK (player_num, match_num)
- FD: (player_num, match_num) -> is_starter, minutes_played
- Neither column depends on only one part of the key (no partial dependency), and neither determines another non-key column. **3NF and BCNF.**

**goal**(goal_num, match_num, scorer_num, assist_num, minute, is_own_goal), PK goal_num
- FD: goal_num -> match_num, scorer_num, assist_num, minute, is_own_goal
- The scorer's team is determined by scorer_num, but it is not stored in goal, so there is no transitive dependency. The credited team of an own goal is derived, not stored. **3NF and BCNF.**

Result: all 10 tables are in 3NF (and in BCNF).

## 3. Schema diagram

The diagram is in `D3_schema.pdf`. It shows each table with its columns, marks PK and FK, and draws a line from each FK to the table it references.

## 4. Mapping from the D2 ER diagram

| D2 construct | Rule | Result |
|---|---|---|
| 6 entity sets | 1 table each | team, player, venue, matches, referee, goal |
| player.position (multivalued, R3) | +1 table (owner key, value) | player_position |
| plays (PLAYER x MATCH, M:N, R11) | +1 table keyed by both FKs; attributes become columns | plays |
| referees (REFEREE x MATCH, M:N, R12) | +1 table keyed by both FKs | match_referee |
| has, assigned_to, home_team, away_team, scored_in, scored_by, assisted_by (1:N) | FK on the N side | FK columns only |
| role, is_starter, minutes_played | M:N attributes | columns of match_referee and plays |

## 5. ON DELETE choices

| Relationship | Action | Why |
|---|---|---|
| team -> player | CASCADE | A roster has no meaning without its team. Blocked until the team's matches are removed. |
| team -> matches (home, away) | RESTRICT | A played match must not lose a team silently. |
| venue -> matches | RESTRICT | A booked field cannot be deleted. Q11 moves a match instead. |
| matches -> goal, plays, match_referee | CASCADE | Goals, appearances, and referee assignments belong to a match. |
| player -> plays | CASCADE | An appearance is about a player. |
| player -> goal (scorer) | RESTRICT | Goal history is protected. |
| player -> goal (assist) | SET NULL | An assist is optional (R14). |
| referee -> match_referee | RESTRICT | A referee with assignments is not deleted. |
| zip_area -> venue | RESTRICT | A zip code in use cannot be removed. |

**Removing a team (for Q10 in D4):** delete the team's matches first (cascading their goals and appearances), then delete the team (cascading its players). Tested in a rolled-back transaction: 14 matches and 14 players are removed, and the rest of the league is unchanged.

## 6. Requirement to enforcement

| Req | Enforced by |
|---|---|
| R1 team | PK, UK team_name, CHECK year |
| R2 player, jersey once per team | PK, UK (team_num, jersey_num) |
| R3 1 to 3 positions | ENUM values; trigger caps at 3 |
| R4 venue and address | PK, UK venue_name, FK zip_code -> zip_area, CHECK capacity |
| R5 match | PK, ENUM status |
| R6 referee | PK, CHECK cert_level 1 to 3 |
| R7 goal | PK, CHECK minute, BOOLEAN own-goal flag |
| R8 one team per player | team_num NOT NULL with FK |
| R9 home != away, one match per ordered pair | CHECK, UK (home_team_num, away_team_num) |
| R10 one venue, no double booking | venue_num NOT NULL, UK (venue_num, match_date, kickoff_time) |
| R11 player belongs to a team in the match | triggers on plays (insert, update) |
| R12 1 to 3 referees, one center | trigger: max 3, one center, max 2 assistants |
| R13 scorer plays for a team in the match | triggers on goal (insert, update) |
| R14 assist from scorer's team, not the scorer | triggers on goal (insert, update) |

Not enforced by the schema, checked by the data instead: at least one referee and exactly one center per match (R12), and at least one position per player (R3). A trigger cannot see rows inserted later, so the sample data satisfies both, and a check query can verify them.

## 7. Sample data (`data.sql`)

Synthetic season; all names and phone numbers are made up.

| Table | Rows | Notes |
|---|---|---|
| team | 8 | The brief fixes the league at 8 teams |
| venue | 4 | The brief fixes 4 fields |
| zip_area | 4 | Chicago zip codes for the 4 venues |
| referee | 20 | 18 active; referees 119 and 120 have no matches yet |
| player | 112 | 14 per team; 155 position rows |
| matches | 56 | Every team plays every other team twice |
| match_referee | 126 | 1 center plus 0 to 2 assistants per match |
| plays | 1,192 | Starters and substitutes in the 47 played matches |
| goal | 114 | 5 own goals; 58 with an assist; 3 scoreless matches |

Status as of 2026-11-22: 47 played, 1 postponed (round 12), 8 scheduled (rounds 13 and 14). Team and venue have fewer than 20 rows because the brief fixes them at 8 and 4; every other main table has 20 or more.

## 8. Verification

- Both files load from scratch on a clean MySQL server with no errors. Row counts are as in section 7.
- Ten bad inserts were each rejected with the intended error, in rolled-back transactions: duplicate jersey, fourth position, team playing itself, double-booked venue slot, player from a non-playing team, extra referee, scorer from a non-playing team, assist from the other team, deleting a team with matches, goal minute out of range. A bad zip code is rejected by the new foreign key.
- Tested on a local MySQL 26.7.0 server. The schema uses only MySQL 8.0 features.
