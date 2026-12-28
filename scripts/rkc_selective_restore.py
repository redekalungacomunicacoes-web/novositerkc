#!/usr/bin/env python3
"""Build a guarded, app-only restore script from the verified pg_dumpall SQL backup."""
import hashlib
import json
import re
import sys
from pathlib import Path

source = Path(sys.argv[1] if len(sys.argv) > 1 else "backup.sql")
output = Path("selective-restore.sql")
report_path = Path("selective-restore-report.json")
text = source.read_text(encoding="utf-8", errors="strict")
marker = re.compile(r"^-- (?:Name|Data for Name): (.*?); Type: ([^;]+); Schema: ([^;]+); Owner: (.*?)(?:\r?\n)?$")
chunks, current, metadata = [], [], None
for line in text.splitlines(keepends=True):
    match = marker.match(line)
    if match:
        if current:
            chunks.append((metadata, "".join(current)))
        metadata = (match.group(1), match.group(2), match.group(3), match.group(4))
        current = [line]
    elif current:
        current.append(line)
if current:
    chunks.append((metadata, "".join(current)))

allowed = {
    ("public", "TYPE"), ("public", "TABLE"), ("public", "TABLE DATA"),
    ("public", "FUNCTION"), ("public", "VIEW"), ("public", "SEQUENCE"),
    ("public", "SEQUENCE OWNED BY"), ("public", "SEQUENCE SET"),
    ("public", "CONSTRAINT"), ("public", "FK CONSTRAINT"), ("public", "INDEX"),
    ("public", "ROW SECURITY"), ("public", "TRIGGER"), ("public", "POLICY"),
    ("public", "COMMENT"), ("public", "ACL"), ("public", "DEFAULT ACL"),
    ("maintenance", "TABLE"), ("maintenance", "TABLE DATA"),
    ("maintenance", "CONSTRAINT"), ("maintenance", "ROW SECURITY"),
    ("maintenance", "INDEX"), ("maintenance", "COMMENT"), ("maintenance", "ACL"),
    ("task_workflow_private", "FUNCTION"), ("task_workflow_private", "ACL"),
}
selected = []
for meta, body in chunks:
    if not meta:
        continue
    name, kind, schema, owner = meta
    if (schema, kind) in allowed:
        if kind in ("ACL", "DEFAULT ACL") and owner != "postgres":
            continue
        selected.append((meta, body))
    elif kind == "SCHEMA" and schema == "-" and name in ("maintenance", "task_workflow_private"):
        selected.append((meta, body))
    elif kind == "ACL" and schema == "-" and name == "SCHEMA task_workflow_private" and owner == "postgres":
        selected.append((meta, body))
    elif schema == "auth" and kind == "TABLE DATA" and name in ("users", "identities"):
        selected.append((meta, body))

# Identity-sequence sections contain ALTER TABLE and therefore follow table creation.
priority = {
    "SCHEMA": 0, "TYPE": 1, "TABLE": 2, "SEQUENCE": 3, "FUNCTION": 4,
    "CONSTRAINT": 10, "FK CONSTRAINT": 11, "INDEX": 12, "VIEW": 13,
    "ROW SECURITY": 14, "TRIGGER": 15, "POLICY": 16,
    "COMMENT": 17, "ACL": 17, "DEFAULT ACL": 17,
    "SEQUENCE OWNED BY": 8, "SEQUENCE SET": 9,
}
def order(item):
    name, kind, schema, owner = item[0]
    if kind == "TABLE DATA" and schema == "auth" and name == "users":
        p = 5
    elif kind == "TABLE DATA" and schema == "auth" and name == "identities":
        p = 6
    elif kind == "TABLE DATA":
        p = 7
    else:
        p = priority.get(kind, 18)
    return (p, schema, name)
selected.sort(key=order)

header = """-- RKC selective restore generated from the verified 2026-12-28 backup.
-- Includes app schemas public, maintenance, task_workflow_private and Auth users/identities only.
-- Excludes Auth sessions/tokens, Storage metadata/blobs, Vault secrets, Cron jobs/logs,
-- Supabase-managed schema definitions, roles, extensions and database-level settings.
SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SET check_function_bodies = false;
SET row_security = off;
"""
body = "\n".join(chunk for _, chunk in selected)
forbidden = [
    r"^\\connect", r"^\\restrict", r"^\\unrestrict", r"^CREATE ROLE",
    r"^ALTER ROLE", r"^CREATE EXTENSION", r"^CREATE DATABASE",
    r"^DROP DATABASE", r"^SET SESSION AUTHORIZATION", r"^RESET SESSION AUTHORIZATION",
]
for pattern in forbidden:
    if re.search(pattern, body, re.M | re.I):
        raise SystemExit("Unsafe statement found in filtered restore: " + pattern)

copy_counts = {}
copy_pattern = re.compile(r"^COPY ([\w]+)\.([\w]+) \([^\n]*\) FROM stdin;\n(.*?)^\\\.\s*$", re.M | re.S)
for match in copy_pattern.finditer(body):
    key = match.group(1) + "." + match.group(2)
    copy_counts[key] = sum(1 for row in match.group(3).splitlines() if row)

public_tables = len(re.findall(r"^CREATE TABLE public\.", body, re.M))
maintenance_tables = len(re.findall(r"^CREATE TABLE maintenance\.", body, re.M))
public_copy_tables = [key for key in copy_counts if key.startswith("public.")]
maintenance_copy_tables = [key for key in copy_counts if key.startswith("maintenance.")]
if public_tables != 97 or len(public_copy_tables) != 97:
    raise SystemExit("Public table/data coverage mismatch.")
if maintenance_tables != 5 or len(maintenance_copy_tables) != 5:
    raise SystemExit("Maintenance table/data coverage mismatch.")
if copy_counts.get("auth.users") != 11 or copy_counts.get("auth.identities") != 11:
    raise SystemExit("Auth users/identities count mismatch.")
if len(re.findall(r"^COPY ", body, re.M)) != len(copy_counts):
    raise SystemExit("COPY block parsing mismatch.")

output.write_text(header + "\n" + body + "\n", encoding="utf-8")
report = {
    "source_sha256": hashlib.sha256(source.read_bytes()).hexdigest(),
    "restore_sha256": hashlib.sha256(output.read_bytes()).hexdigest(),
    "public_tables": public_tables,
    "public_rows": sum(v for k, v in copy_counts.items() if k.startswith("public.")),
    "maintenance_tables": maintenance_tables,
    "maintenance_rows": sum(v for k, v in copy_counts.items() if k.startswith("maintenance.")),
    "auth_users": copy_counts["auth.users"],
    "auth_identities": copy_counts["auth.identities"],
    "included_copy_tables": len(copy_counts),
    "included_copy_rows": sum(copy_counts.values()),
    "functions": sum(1 for meta, _ in selected if meta[1] == "FUNCTION"),
    "views": sum(1 for meta, _ in selected if meta[1] == "VIEW"),
    "policies": sum(1 for meta, _ in selected if meta[1] == "POLICY"),
    "triggers": sum(1 for meta, _ in selected if meta[1] == "TRIGGER"),
    "schemas_created": [meta[0] for meta, _ in selected if meta[1] == "SCHEMA"],
    "sql_execution_performed": False,
}
report_path.write_text(json.dumps(report, indent=2), encoding="utf-8")
print(json.dumps(report, indent=2))
