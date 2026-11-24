# D3: Schema, Sports League (LCSL)

CS 480 · Term Project · Milestone M3

Files: `schema.sql` and `data.sql`. Run: `mysql < schema.sql`, then `mysql < data.sql`.

## 1. Tables

PK = primary key, FK = foreign key, UK = unique key.

- team(team_num, team_name, neighborhood, year_joined): PK team_num; UK team_name
- player(player_num, team_num, first_name, last_name, d_o_b, jersey_num): PK player_num; FK team_num -> team; UK (team_num, jersey_num)
- player_position(player_num, position_name): PK (player_num, position_name); FK player_num -> player
- zip_area(zip_code, city): PK zip_code
- venue(venue_num, venue_name, street, zip_code, capacity): PK venue_num; FK zip_code -> zip_area; UK venue_name
- matches(match_num, match_date, kickoff_time, status, home_team_num, away_team_num, venue_num): PK match_num; FK home_team_num, away_team_num -> team; FK venue_num -> venue; UK (home_team_num, away_team_num); UK (venue_num, match_date, kickoff_time)
- referee(referee_num, first_name, last_name, phone, cert_level): PK referee_num
- match_referee(match_num, referee_num, role): PK (match_num, referee_num); FK match_num -> matches; FK referee_num -> referee
- plays(player_num, match_num, is_starter, minutes_played): PK (player_num, match_num); FK player_num -> player; FK match_num -> matches
- goal(goal_num, match_num, scorer_num, assist_num, minute, is_own_goal): PK goal_num; FK match_num -> matches; FK scorer_num, assist_num -> player

**Table count: 10**
- 6 entity sets: team, player, venue, matches, referee, goal
- +1 multivalued attribute: player_position
- +2 many-to-many relationships: plays, match_referee
- +1 normalization split: zip_area (see section 2)

## 2. 3NF check

Each table: its primary key, all its functional dependencies (FDs), and the conclusion.

**team**(team_num, team_name, neighborhood, year_joined), PK team_num
- FDs: team_num -> team_name, neighborhood, year_joined; team_name -> team_num, neighborhood, year_joined (unique)
- Every left side is a key. **3NF.**

**player**(player_num, team_num, first_name, last_name, d_o_b, jersey_num), PK player_num
- FDs: player_num -> team_num, first_name, last_name, d_o_b, jersey_num; (team_num, jersey_num) -> player_num, first_name, last_name, d_o_b
- Every left side is a key. jersey_num alone determines nothing. **3NF.**

**player_position**(player_num, position_name), PK (player_num, position_name)
- FDs: none beyond the key. No non-key columns. **3NF.**

**zip_area**(zip_code, city), PK zip_code
- FDs: zip_code -> city
- The left side is the key. **3NF.**

**venue**(venue_num, venue_name, street, zip_code, capacity), PK venue_num
- FDs: venue_num -> venue_name, street, zip_code, capacity; venue_name -> venue_num, street, zip_code, capacity (unique)
- Non-key columns determine nothing else. **3NF.**

**matches**(match_num, match_date, kickoff_time, status, home_team_num, away_team_num, venue_num), PK match_num
- FDs: match_num -> all other columns; (venue_num, match_date, kickoff_time) -> match_num; (home_team_num, away_team_num) -> match_num
- Every left side is a key. **3NF.**

**referee**(referee_num, first_name, last_name, phone, cert_level), PK referee_num
- FDs: referee_num -> first_name, last_name, phone, cert_level
- The left side is the key. **3NF.**

**match_referee**(match_num, referee_num, role), PK (match_num, referee_num)
- FDs: (match_num, referee_num) -> role
- The left side is the key. **3NF.**

**plays**(player_num, match_num, is_starter, minutes_played), PK (player_num, match_num)
- FDs: (player_num, match_num) -> is_starter, minutes_played
- The left side is the key. **3NF.**

**goal**(goal_num, match_num, scorer_num, assist_num, minute, is_own_goal), PK goal_num
- FDs: goal_num -> match_num, scorer_num, assist_num, minute, is_own_goal
- The left side is the key. The scorer's team is not stored, so there is no transitive dependency. **3NF.**

Summary: all 10 tables are in 3NF.

**Fix:** the first version of `venue` also held `city`. Then zip_code -> city was a transitive dependency (a non-key column determining another non-key column), so the table was not in 3NF. I moved zip_code and city into `zip_area` and linked it from `venue`.

## 3. Schema diagram

Figure 1 shows each table's columns, with PK and FK marked. Each arrow runs from a foreign key to the table it references.
