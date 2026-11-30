"""Read the project's .sql files so the app runs exactly the SQL we submitted.

- run_script(): executes schema.sql / data.sql, including the DELIMITER // trigger blocks
  (PyMySQL cannot parse DELIMITER, so we split statements ourselves).
- load_catalog(): splits queries.sql into named blocks using the "-- NAME:" headers,
  and pulls out the Q/R requirement ids and the "Query type" line from each header.
"""
import os
import re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def path(name):
    return os.path.join(ROOT, name)


def split_script(text):
    """Split a MySQL script into statements, honoring DELIMITER changes."""
    statements, buf, delim = [], [], ";"
    for raw in text.splitlines():
        line = raw.rstrip()
        stripped = line.strip()
        if not buf and (not stripped or stripped.startswith("--")):
            continue
        if stripped.upper().startswith("DELIMITER "):
            delim = stripped.split(None, 1)[1].strip()
            continue
        buf.append(line)
        if stripped.endswith(delim):
            stmt = "\n".join(buf).rstrip()
            stmt = stmt[: len(stmt) - len(delim)].rstrip()
            if stmt.strip():
                statements.append(stmt)
            buf = []
    tail = "\n".join(buf).strip()
    if tail:
        statements.append(tail)
    return statements


def run_script(cursor, filename):
    with open(path(filename), encoding="utf-8") as f:
        for stmt in split_script(f.read()):
            cursor.execute(stmt)


HEADER = re.compile(r"^-- ([A-Z][A-Z0-9_ ]+):\s*$")


def _slug(name):
    return re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def load_catalog():
    """Return {key: {name, qid, reqs, kind, description, sql, statements}} from queries.sql."""
    with open(path("queries.sql"), encoding="utf-8") as f:
        lines = f.read().splitlines()

    blocks, current = [], None
    for line in lines:
        m = HEADER.match(line)
        if m:
            current = {"name": m.group(1).strip(), "lines": []}
            blocks.append(current)
        elif current is not None:
            current["lines"].append(line)

    catalog = {}
    for b in blocks:
        comments = [l[3:].strip() for l in b["lines"] if l.startswith("-- ")]
        first = comments[0] if comments else ""
        qid = re.search(r"\bQ(\d+)\b", first)
        reqs = re.findall(r"\bR\d+\b", first)
        kind = next((c.split(":", 1)[1].strip() for c in comments if c.lower().startswith("query type")), "")
        desc = [c for c in comments[1:] if not c.lower().startswith("query type")]
        body = "\n".join(b["lines"]).strip()
        key = _slug(b["name"])
        catalog[key] = {
            "key": key,
            "name": b["name"].title(),
            "qid": f"Q{qid.group(1)}" if qid else None,
            "reqs": reqs,
            "kind": kind,
            "header": first,
            "description": desc,
            "sql": body,
            "statements": split_script(body),
        }
    return catalog


if __name__ == "__main__":
    for k, v in load_catalog().items():
        print(f"{k:28} {v['qid'] or '-':4} {','.join(v['reqs']):18} {len(v['statements'])} stmt  {v['kind']}")
