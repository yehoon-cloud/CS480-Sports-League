# Lakeshore Community Soccer League (LCSL) Database

CS 480 Database Systems · Term Project
Rudhva Patel · Jinghui Pang · Yehoon Choi · Alexandru Demidetchi

A MySQL database for a weekend adult soccer league that was being run out of spreadsheets:
8 teams of about 14 players, a double round robin (56 matches) on city fields, referees,
every goal and assist, and every player's minutes. One season at a time.

## Files

| File | Milestone | What it is |
|---|---|---|
| `CS480_-_Final_Project-M1-Requirements.pdf` | M1 | Client brief, interview, requirements R1–R14 and Q1–Q11 |
| `CS_480_D2_ER_Design.pdf` | M2 | ER diagram, relationship table, design decisions |
| `D3_schema.md` / `D3_schema.pdf` | M3 | Relational schema, 3NF check, schema diagram |
| `schema.sql` | M3 | Creates `soccer_league_db`: 10 tables, keys, CHECKs, 5 triggers |
| `data.sql` | M3 | Sample season: 8 teams, 112 players, 5 venues, 20 referees, 56 matches |
| `queries.sql` | M4 | Views `goal_credit` and `match_score`, queries Q1–Q11 |
| `app/` | Demo | Web front end that runs the SQL above (see `app/README.md`) |

## Load the database

```bash
mysql -u root -p < schema.sql
mysql -u root -p < data.sql
mysql -u root -p < queries.sql    # creates the views and runs Q1–Q11
```

Note: Q11 in `queries.sql` ends with `COMMIT`, so running the file moves match 49 to venue 4.
Reload `schema.sql` and `data.sql` to get the original data back.

## Run the front end

Needs MySQL 8 and Python 3.10+.

```bash
docker compose -f app/docker-compose.yml up -d   # or use your own MySQL
./app/run.sh                                     # then open http://localhost:8000
```

The app loads `schema.sql` and `data.sql` itself on first start. If your MySQL root user has
a password: `DB_PASSWORD=yourpassword ./app/run.sh`. More in `app/README.md`.
