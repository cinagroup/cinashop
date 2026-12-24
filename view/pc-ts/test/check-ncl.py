"""Check catalog basic numbers against local WIPO classification_top_structure archives."""
import json
from pathlib import Path
import sys
from xml.etree import ElementTree
from zipfile import ZipFile


def check(path, items):
    with ZipFile(path) as archive:
        [xml] = [name for name in archive.namelist() if name.endswith(".xml")]
        root = ElementTree.fromstring(archive.read(xml))
    version = root.attrib["edition"] + "-" + root.attrib["version"]
    classes = {
        group.attrib["classNumber"].zfill(2): {row.attrib["basicNumber"] for row in group}
        for group in root
    }
    if set(classes) != {f"{code:02}" for code in range(1, 46)}:
        raise ValueError(f"Unexpected class list in {path}")
    for item in items:
        code = item["category"]
        for number in item["basicNumbers"]:
            if number[:2] != code or number[2:] not in classes[code]:
                raise ValueError(f"{version}: {item.get('name') or item['store_name']} {number}")
    print(f"NCL {version} / {len(items)} items / {sum(bool(i['basicNumbers']) for i in items)} with basic numbers")
    return version


if __name__ == "__main__":
    catalog = Path(__file__).resolve().parents[1] / "public/hainei/catalog.json"
    feed = json.loads(catalog.read_text(encoding="utf-8"))
    rows = feed["list"] + feed["serviceGuides"] + feed["services"]
    versions = {check(path, rows) for path in sys.argv[1:]}
    if feed["nclVersion"] not in versions:
        sys.exit("Supply the classification_top_structure ZIP for NCL " + feed["nclVersion"])
