# Lakeshore Community Soccer League - D5

A lightweight web application for interacting with the soccer league database, using HTML, CSS, and JavaScript for the frontend and Python with PyMySQL for the backend.

## Requirements

- Python 3
- MySQL 8
- Web browser

## Setup

Start MySQL. If the database has not already been initialized, run the following commands from the root directory of the repository:

```bash
mysql -u root -p < schema.sql
mysql -u root -p < data.sql
mysql -u root -p < queries.sql
```

If your MySQL account requires a password, run:

```bash
export DB_PASSWORD="your_password"
```

## Run the application

From the root directory of the repository, run:

```bash
./simple_app/run.sh
```

The script creates a virtual environment, installs PyMySQL, and starts the server.

Open http://localhost:8000 in your web browser.

Press Ctrl+C to stop the server.

## Features

- Players: View all players in the database.
- Search Players: Search for players by first or last name.
- League Standings: View the league standings report from D4.
- Add Player: Insert a new player and display any database constraint errors.

All SQL statements that accept user input are parameterized.