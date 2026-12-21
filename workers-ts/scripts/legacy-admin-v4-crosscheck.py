"""Read a local copy of the public V4 HTML manual. Never fetch or modify a route."""
import hashlib
import html
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
BASE = "751460f5ffa7016066c19c439d77186344931c4f"
DIGEST = "ded510687a19db8dc308c97881cddd129d56ddd67af28d3701e37b3c041e49b2"


def admin_at_base(file):
    raw = subprocess.check_output(["git", "show", BASE + ":workers-ts/audit/" + file], cwd=ROOT)
    return json.loads(raw)["surfaces"]["admin"]


def compare(raw):
    if hashlib.sha256(raw).hexdigest() != DIGEST:
        raise ValueError("Unexpected V4 reference digest. Review the edition before comparing.")
    text = " ".join(html.unescape(re.sub("<[^>]+>", " ", raw.decode("utf-8"))).split())
    routes = admin_at_base("legacy-route-authority.json")
    remaining = admin_at_base("legacy-api-continuation-20261211.json")["actionableRemaining"]
    matched = set()
    for hit in re.finditer(r"基本信息 Path： (/adminapi/\S+) Method： ([A-Z]+) ", text):
        path, method = hit.groups()
        # The sole alias is documented as the membership level ID in both versions.
        if method == "GET" and path == "/adminapi/user/user_level/task/:id":
            path = "/adminapi/user/user_level/task/:level_id"
        key = method + " " + path
        if key not in remaining:
            continue
        if key in matched:
            raise ValueError("Ambiguous manual operation " + key)
        matched.add(key)
        route, = [r for r in routes if r["method"] == method and r["path"] == path]
        deprecated = text[:hit.start()].endswith("（已废弃） ")
        inputs = text[hit.end():text.index("返回数据", hit.end())]
        fields = re.findall(r"\b([a-z_]+) text (?:是|否) ", inputs)
        yield (route["line"], key, route["target"], ", ".join(fields), deprecated)


if __name__ == "__main__":
    rows = sorted(compare(Path(sys.argv[1]).read_bytes()))
    print("| admin.php 行 | 方法和路径 | 快照目标 | V4 表单字段 | V4 标记废弃 |")
    print("| ---: | --- | --- | --- | --- |")
    for line, key, target, fields, deprecated in rows:
        flag = "是" if deprecated else "—"
        print(f"| {line} | `{key}` | `{target}` | {fields or '—'} | {flag} |")
