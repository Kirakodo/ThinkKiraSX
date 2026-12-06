#!/usr/bin/env python3
# ThinkKira – viele Offline-Karten auf einmal aus einer OSM-PBF-Datei bauen (für den Workflow „ThinkKira Karten Deutschland“).
# Braucht osmium-tool. Regionen: JSON-Liste mit name, title, bbox [S,W,N,O], optional budget (KB), minLevel, kind.
#
#   python3 tools/mapgen/batch.py --pbf germany-filtered.osm.pbf --regions regions.json --out karten/
#
# Schreibt <name>.tkm je Region und karten.json (Verzeichnis für den Konfigurator).
# Daten: © OpenStreetMap-Mitwirkende, ODbL.
# SPDX-License-Identifier: GPL-3.0-only
import argparse
import json
import os
import subprocess
from concurrent.futures import ThreadPoolExecutor
import sys

HERE = os.path.dirname(os.path.abspath(__file__))

ap = argparse.ArgumentParser()
ap.add_argument("--pbf", required=True)
ap.add_argument("--regions", required=True)
ap.add_argument("--out", default="karten")
ap.add_argument("--chunk", type=int, default=3, help="Regionen je osmium-Durchlauf (je Auszug ca. 2 GB Speicher)")
ap.add_argument("--all", action="store_true", help="Zusatzkarten „voll-…“ mit allen Straßen und Wegen (bei Bedarf geteilt) statt der Standardkarten")
ap.add_argument("--min-objects", type=int, default=300, help="Regionen mit weniger OSM-Objekten auslassen (Meer, Ausland)")
a = ap.parse_args()

regions = json.load(open(a.regions, encoding="utf-8"))
os.makedirs(a.out, exist_ok=True)
work = os.path.join(a.out, "_work")
os.makedirs(work, exist_ok=True)
index, failed = [], []

for i in range(0, len(regions), a.chunk):
    part = regions[i : i + a.chunk]
    cfg = {"directory": work, "extracts": []}
    for r in part:
        s, w, n, e = r["bbox"]
        cfg["extracts"].append({"output": r["name"] + ".osm.pbf", "bbox": [w, s, e, n]})
    cfg_path = os.path.join(work, "extracts.json")
    json.dump(cfg, open(cfg_path, "w"))
    subprocess.run(["osmium", "extract", "-c", cfg_path, "--overwrite", "-s", "complete_ways", a.pbf], check=True)
    def one(r):
        """Region bauen (alle Straßen und Wege, bei Bedarf in Teilkarten geteilt) → (Region, Ergebnis oder Fehlertext)"""
        pbf = os.path.join(work, r["name"] + ".osm.pbf")
        gj = os.path.join(work, r["name"] + ".geojsonseq")
        subprocess.run(["osmium", "export", "-f", "geojsonseq", "--overwrite", "-o", gj, pbf], check=True, stderr=subprocess.DEVNULL)
        info = os.path.join(work, r["name"] + ".info.json")
        tkm = os.path.join(a.out, ("voll-" if a.all else "") + r["name"] + ".tkm")
        cmd = [sys.executable, os.path.join(HERE, "mapgen.py"), "--geojson", gj, "--bbox", ",".join(str(x) for x in r["bbox"]),
               "--budget", str(r.get("budget", 700)), "--out", tkm, "--info", info]
        cmd += ["--all"] if a.all else ["--min-level", str(r.get("minLevel", 1))]
        res = subprocess.run(cmd, capture_output=True, text=True)
        os.remove(pbf)
        os.remove(gj)
        if res.returncode != 0:
            return r, (res.stdout.strip().splitlines()[-1:] or [res.stderr.strip()[-300:]])
        return r, json.load(open(info, encoding="utf-8"))

    with ThreadPoolExecutor(max_workers=len(part)) as pool:
        results = list(pool.map(one, part))
    for r, inf in results:
        if isinstance(inf, list):
            print(f"✗ {r['name']}: {inf}", flush=True)
            failed.append(r["name"])
            continue
        if inf["objects"] < a.min_objects:
            for pt in inf.get("parts", [{"file": os.path.basename(r["name"] + ".tkm")}]):
                os.remove(os.path.join(a.out, pt["file"]))
            print(f"– {r['name']}: leer, ausgelassen", flush=True)
            continue
        if not a.all:  # Standardkarte wie bisher: eine Datei, höchste passende Detailstufe
            title = r.get("title") or ("Umgebung " + " / ".join(inf["places"][:2]) if inf["places"] else r["name"])
            index.append({"name": r["name"], "title": title, "kind": r.get("kind", "region"), "bbox": r["bbox"], "level": inf["level"], "bytes": inf["bytes"]})
            print(f"✓ {r['name']}: {title}, Stufe {inf['level']}, {inf['bytes'] // 1024} KB", flush=True)
            continue
        parts = inf["parts"]
        group = r.get("title") or ("Umgebung " + " / ".join(inf["places"][:2]) if inf["places"] else r["name"])
        for k, pt in enumerate(parts, 1):
            pl = pt["places"]
            if len(parts) == 1:
                title = group
            else:
                # Teilname: größter Ort im Teil; steckt der schon im Regionsnamen, die Himmelsrichtung
                pb, (s, w, n, e) = pt["bbox"], r["bbox"]
                dy, dx = ((pb[0] + pb[2]) / 2 - (s + n) / 2) / (n - s), ((pb[1] + pb[3]) / 2 - (w + e) / 2) / (e - w)
                side = ("Nord" if dy > 0.15 else "Süd" if dy < -0.15 else "") + ("west" if dx < -0.15 else "ost" if dx > 0.15 else "")
                side = (side[0].upper() + side[1:]) if side else "Mitte"
                name = next((p for p in pl if p not in group), None)
                title = group + " – " + (name or side)
            index.append({"name": pt["file"][:-4], "title": title, "kind": "full", "group": group, "bbox": pt["bbox"], "level": 3, "bytes": pt["bytes"]})
        print(f"✓ {r['name']}: {len(parts)} Karte(n) mit allen Wegen, {sum(p['bytes'] for p in parts) // 1024} KB", flush=True)

index.sort(key=lambda x: ({"full": 0, "region": 1}.get(x["kind"], 2), x.get("group", ""), x["title"]))
json.dump({"version": 2, "license": "Kartendaten © OpenStreetMap-Mitwirkende, ODbL", "maps": index},
          open(os.path.join(a.out, "karten.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"{len(index)} Karten, {len(failed)} fehlgeschlagen: {', '.join(failed)}")
