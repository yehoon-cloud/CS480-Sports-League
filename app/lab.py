"""Integrity Lab: statements that try to break each rule. Every test runs inside a
transaction that is always rolled back, so the sample data is never changed.

expect = "blocked" means the database should reject the last statement;
expect = "allowed" is a control case that should succeed.
"""

def _fourth_position(cur):
    # player 218 already has three positions; pick the one it does not have
    cur.execute("""SELECT p FROM (SELECT 'goalkeeper' p UNION SELECT 'defender' UNION SELECT 'midfielder'
                   UNION SELECT 'forward') x WHERE p NOT IN
                   (SELECT position_name FROM player_position WHERE player_num = 218) LIMIT 1""")
    row = cur.fetchone()
    return [f"INSERT INTO player_position (player_num, position_name) VALUES (218, '{row[0]}')"]


TESTS = [
    dict(id="r1_dup_name", req="R1", mech="UNIQUE", title="Two teams with the same name",
         sql=["INSERT INTO team VALUES (99, 'Lions FC', 'Test Park', 2026)"]),
    dict(id="r1_year", req="R1", mech="CHECK", title="Team joining in the future (2030)",
         sql=["INSERT INTO team VALUES (99, 'Future FC', 'Test Park', 2030)"]),
    dict(id="r2_dup_jersey", req="R2", mech="UNIQUE", title="Reuse jersey #8 on Blue Stars FC",
         sql=["INSERT INTO player VALUES (999, 1, 'Test', 'Player', '2000-01-01', 8)"]),
    dict(id="r2_jersey_range", req="R2", mech="CHECK", title="Jersey number 100",
         sql=["INSERT INTO player VALUES (999, 1, 'Test', 'Player', '2000-01-01', 100)"]),
    dict(id="r3_fourth_position", req="R3", mech="TRIGGER", title="Give player 218 a fourth position",
         sql=_fourth_position),
    dict(id="r3_bad_position", req="R3", mech="CHECK", title="Position 'striker' (not in the list)",
         sql=["INSERT INTO player_position VALUES (201, 'striker')"]),
    dict(id="r4_dup_venue", req="R4", mech="UNIQUE", title="Second venue named 'Northside Field'",
         sql=["INSERT INTO venue VALUES (9, 'Northside Field', '1 Test St', '60624', 100)"]),
    dict(id="r4_bad_zip", req="R4", mech="FOREIGN KEY", title="Venue in an unknown ZIP code",
         sql=["INSERT INTO venue VALUES (9, 'Test Field', '1 Test St', '99999', 100)"]),
    dict(id="r5_bad_status", req="R5", mech="CHECK", title="Match status 'cancelled'",
         sql=["UPDATE matches SET status = 'cancelled' WHERE match_num = 49"]),
    dict(id="r6_cert", req="R6", mech="CHECK", title="Referee with certification level 5",
         sql=["INSERT INTO referee VALUES (199, 'Test', 'Ref', '312-555-0000', 5)"]),
    dict(id="r7_minute", req="R7", mech="CHECK", title="Goal in minute 130",
         sql=["INSERT INTO goal VALUES (9999, 1, 201, NULL, 130, FALSE)"]),
    dict(id="r8_no_team", req="R8", mech="FOREIGN KEY", title="Player on a team that does not exist",
         sql=["INSERT INTO player VALUES (999, 99, 'Test', 'Player', '2000-01-01', 7)"]),
    dict(id="r9_self", req="R9", mech="CHECK", title="Blue Stars FC playing itself",
         sql=["INSERT INTO matches VALUES (999, '2026-12-12', '09:00', 'scheduled', 1, 1, 1)"]),
    dict(id="r9_dup_pair", req="R9", mech="UNIQUE", title="Blue Stars FC hosts Lincoln Park Hawks a second time",
         sql=["INSERT INTO matches VALUES (999, '2026-12-12', '09:00', 'scheduled', 1, 8, 1)"]),
    dict(id="r10_double_book", req="R10", mech="UNIQUE", title="Move match 49 onto Westside Field at 11:00 (match 50 is there)",
         sql=["UPDATE matches SET venue_num = 2, kickoff_time = '11:00:00' WHERE match_num = 49"]),
    dict(id="r10_delete_venue", req="R10", mech="FK RESTRICT", title="Delete a venue that has matches",
         sql=["DELETE FROM venue WHERE venue_num = 1"]),
    dict(id="r11_outsider", req="R11", mech="TRIGGER", title="Golden Knights player appears in Blue Stars vs Lincoln Park",
         sql=["INSERT INTO plays VALUES (215, 1, TRUE, 90)"]),
    dict(id="r11_minutes", req="R11", mech="CHECK", title="Appearance of 130 minutes",
         sql=["INSERT INTO plays VALUES (201, 49, TRUE, 130)"]),
    dict(id="r12_second_center", req="R12", mech="TRIGGER", title="Second center referee for match 1",
         sql=["INSERT INTO match_referee VALUES (1, 101, 'center')"]),
    dict(id="r12_third_assistant", req="R12", mech="TRIGGER", title="Third assistant referee for match 1",
         sql=["INSERT INTO match_referee VALUES (1, 101, 'assistant')"]),
    dict(id="r12_delete_ref", req="R12", mech="FK RESTRICT", title="Delete a referee who has worked matches",
         sql=["DELETE FROM referee WHERE referee_num = 102"]),
    dict(id="r13_outsider_scorer", req="R13", mech="TRIGGER", title="Golden Knights player scores in Blue Stars vs Lincoln Park",
         sql=["INSERT INTO goal VALUES (9999, 1, 215, NULL, 10, FALSE)"]),
    dict(id="r14_self_assist", req="R14", mech="TRIGGER", title="Player assists their own goal",
         sql=["INSERT INTO goal VALUES (9999, 1, 201, 201, 10, FALSE)"]),
    dict(id="r14_cross_team", req="R14", mech="TRIGGER", title="Assist from the opposing team",
         sql=["INSERT INTO goal VALUES (9999, 1, 201, 305, 10, FALSE)"]),
    dict(id="ok_valid_goal", req="R13", mech="Control", title="A valid goal with a teammate's assist", expect="allowed",
         sql=["INSERT INTO goal VALUES (9999, 1, 201, 203, 10, FALSE)"]),
]

for t in TESTS:
    t.setdefault("expect", "blocked")


def run(conn, test):
    cur = conn.cursor()
    conn.begin()
    try:
        stmts = test["sql"](cur) if callable(test["sql"]) else list(test["sql"])
        try:
            affected = 0
            for s in stmts:
                affected = cur.execute(s)
            outcome = dict(blocked=False, rows=affected, code=None, message=f"OK, {affected} row(s) affected")
        except Exception as e:  # pymysql errors carry (code, message)
            code, msg = (e.args + (None, None))[:2] if e.args else (None, str(e))
            outcome = dict(blocked=True, code=code, message=str(msg))
    finally:
        conn.rollback()
    passed = outcome["blocked"] == (test["expect"] == "blocked")
    return dict(id=test["id"], req=test["req"], mech=test["mech"], title=test["title"],
                expect=test["expect"], sql=stmts, passed=passed, **outcome)


def describe():
    return [dict(id=t["id"], req=t["req"], mech=t["mech"], title=t["title"], expect=t["expect"],
                 sql=None if callable(t["sql"]) else t["sql"]) for t in TESTS]
