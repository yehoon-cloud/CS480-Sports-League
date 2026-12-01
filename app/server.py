import datetime
import decimal
import json
import os

from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import unquote, urlparse

import pymysql


# Database settings

DB = dict(
   host=os.environ.get("DB_HOST", "127.0.0.1"),
   port=int(os.environ.get("DB_PORT", "3306")),
   user=os.environ.get("DB_USER", "root"),
   password=os.environ.get("DB_PASSWORD", ""),
   charset="utf8mb4",
)

DB_NAME = os.environ.get("DB_NAME", "soccer_league_db")

STATIC = os.path.join(os.path.dirname(os.path.abspath(__file__)), "static")


# Database helper functions

# retrieves the league standings query from queries.sql
def load_standings_query():
   root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
   path = os.path.join(root, "queries.sql")

   with open(path, encoding="utf-8") as f:
       sql = f.read()

   start = sql.index("WITH team_results AS (")
   end = sql.index(";", start)

   return sql[start:end + 1]


# establishes a connection to the MySQL database
def connect():
   return pymysql.connect(**DB, database=DB_NAME, autocommit=False)


# executes a SQL query and retrieves its column names and rows
def rows(cur, sql, params=None):
   cur.execute(sql, params)
   cols = [d[0] for d in cur.description] if cur.description else []
   return cols, [dict(zip(cols, r)) for r in cur.fetchall()]


# organizes the query results into a dictionary
def table(cur, sql, params=None):
   cols, data = rows(cur, sql, params)
   return dict(columns=cols, rows=data)


# API handlers

# retrieves all player records from the player table
def api_players(cur, _):
   sql = """SELECT player_num, first_name, last_name, d_o_b,
                   team_num, jersey_num
            FROM player
            ORDER BY last_name, first_name"""

   out = table(cur, sql)
   out["sql"] = sql
   return out


# retrieves players whose names match the search value
def api_search(cur, name):
   name = unquote(name or "")
   pattern = f"%{name}%"

   sql = """SELECT player_num, first_name, last_name, d_o_b,
                   team_num, jersey_num
            FROM player
            WHERE first_name LIKE %s OR last_name LIKE %s
            ORDER BY last_name, first_name"""

   out = table(cur, sql, (pattern, pattern))
   out["sql"] = sql
   return out


# retrieves the league standings using the existing D4 query
def api_standings(cur, _):
   sql = load_standings_query()

   out = table(cur, sql)
   out["sql"] = sql
   return out


# inserts a new player into the player table
def api_add_player(conn, body):
   sql = """INSERT INTO player
            (player_num, first_name, last_name, d_o_b,
             team_num, jersey_num)
            VALUES (%s, %s, %s, %s, %s, %s)"""

   params = (
       body["player_num"],
       body["first_name"],
       body["last_name"],
       body["d_o_b"],
       body["team_num"],
       body["jersey_num"],
   )

   try:
       cur = conn.cursor()
       cur.execute(sql, params)
       conn.commit()

       return dict(message="Player added successfully.", sql=sql)

   except pymysql.MySQLError:
       conn.rollback()
       raise


# API routes

GET_ROUTES = {
   "players": api_players,
   "search": api_search,
   "standings": api_standings,
}

POST_ROUTES = {
   "add-player": api_add_player,
}


# HTTP helper functions

# converts MySQL values into JSON-compatible values
def to_json(o):
   if isinstance(o, (datetime.date, datetime.datetime)):
       return o.isoformat()

   if isinstance(o, decimal.Decimal):
       return int(o) if o == int(o) else float(o)

   if isinstance(o, datetime.timedelta):
       return str(o)

   raise TypeError(type(o))


MIME = {
   ".html": "text/html",
   ".js": "application/javascript",
   ".css": "text/css",
}


# HTTP request handler

class Handler(BaseHTTPRequestHandler):

   # sends an HTTP response to the client
   def send(self, code, payload, ctype="application/json"):
       body = (
           payload if isinstance(payload, bytes)
           else json.dumps(payload, default=to_json).encode()
       )

       self.send_response(code)
       self.send_header("Content-Type", ctype + "; charset=utf-8")
       self.send_header("Content-Length", str(len(body)))
       self.end_headers()
       self.wfile.write(body)


   # sends an error response to the client
   def fail(self, e):
       if isinstance(e, pymysql.MySQLError):
           return self.send(400, dict(error=str(e)))

       if isinstance(e, (KeyError, ValueError)):
           return self.send(400, dict(error=str(e)))

       return self.send(500, dict(error=str(e)))


   # handles incoming HTTP GET requests
   def do_GET(self):
       path = urlparse(self.path).path

       if path.startswith("/api/"):
           parts = path[5:].strip("/").split("/", 1)
           fn = GET_ROUTES.get(parts[0])

           if not fn:
               return self.send(404, dict(error="Unknown endpoint"))

           try:
               conn = connect()

               try:
                   arg = parts[1] if len(parts) > 1 else None
                   return self.send(200, fn(conn.cursor(), arg))
               finally:
                   conn.close()

           except Exception as e:
               return self.fail(e)

       # serves HTML, CSS, and JavaScript files
       rel = "index.html" if path == "/" else path.lstrip("/")
       full = os.path.normpath(os.path.join(STATIC, rel))

       if os.path.commonpath([STATIC, full]) != STATIC or not os.path.isfile(full):
           return self.send(404, b"File not found", "text/plain")

       with open(full, "rb") as f:
           self.send(
               200,
               f.read(),
               MIME.get(os.path.splitext(full)[1], "application/octet-stream")
           )


   # handles incoming HTTP POST requests
   def do_POST(self):
       path = urlparse(self.path).path

       if not path.startswith("/api/"):
           return self.send(404, dict(error="Unknown endpoint"))

       endpoint = path[5:].strip("/")
       fn = POST_ROUTES.get(endpoint)

       if not fn:
           return self.send(404, dict(error="Unknown endpoint"))

       try:
           length = int(self.headers.get("Content-Length", 0))
           body = json.loads(self.rfile.read(length))

           conn = connect()

           try:
               return self.send(200, fn(conn, body))
           finally:
               conn.close()

       except Exception as e:
           return self.fail(e)


# starts the web server
def main():
   port = int(os.environ.get("PORT", "8000"))

   server = ThreadingHTTPServer(("127.0.0.1", port), Handler)

   print(f"LCSL League Manager running on http://localhost:{port}")

   try:
       server.serve_forever()

   except KeyboardInterrupt:
       print("\nStopped.")

   finally:
       server.server_close()


if __name__ == "__main__":
   main()