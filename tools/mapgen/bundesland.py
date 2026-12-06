#!/usr/bin/env python3
# ThinkKira – Karten im Verzeichnis karten.json ihrem Bundesland zuordnen (Feld „land“, nach der Kartenmitte).
#   osmium export -f geojson Grenzen (admin_level=4, ISO3166-2 DE-…) → --boundaries
#   python3 tools/mapgen/bundesland.py --boundaries laender.geojson --index karten/karten.json
# SPDX-License-Identifier: GPL-3.0-only
import argparse
import json

ap = argparse.ArgumentParser()
ap.add_argument("--boundaries", required=True)
ap.add_argument("--index", required=True)
a = ap.parse_args()


def rings(geom):
    """Polygone mit ausgedünnten Ringen (höchstens 4000 Punkte, reicht für die Zuordnung) und Ausdehnung"""
    polys = geom["coordinates"] if geom["type"] == "MultiPolygon" else [geom["coordinates"]] if geom["type"] == "Polygon" else []
    out = []
    for poly in polys:
        poly = [r[:: max(1, len(r) // 4000)] for r in poly]
        xs, ys = [p[0] for p in poly[0]], [p[1] for p in poly[0]]
        out.append(((min(xs), min(ys), max(xs), max(ys)), poly))
    return out


def inside(lon, lat, poly):
    """Punkt im Polygon (äußerer Ring, Löcher abgezogen)"""
    def in_ring(r):
        c = False
        for (x1, y1), (x2, y2) in zip(r, r[1:] + r[:1]):
            if (y1 > lat) != (y2 > lat) and lon < (x2 - x1) * (lat - y1) / (y2 - y1) + x1:
                c = not c
        return c
    return in_ring(poly[0]) and not any(in_ring(h) for h in poly[1:])


lands = []
for ft in json.load(open(a.boundaries, encoding="utf-8"))["features"]:
    p = ft.get("properties") or {}
    iso = p.get("ISO3166-2", "")
    if not iso.startswith("DE-") or not ft.get("geometry"):
        continue
    lands.append((p.get("name:de") or p.get("name"), rings(ft["geometry"])))
print(len(lands), "Bundesländer")

idx = json.load(open(a.index, encoding="utf-8"))
miss = 0
for m in idx["maps"]:
    s, w, n, e = m["bbox"]
    best = None
    # Mitte, sonst ein paar Punkte drumherum (Mitte im Ausland oder auf dem Meer)
    for f in [(0.5, 0.5), (0.3, 0.3), (0.3, 0.7), (0.7, 0.3), (0.7, 0.7), (0.5, 0.2), (0.5, 0.8), (0.2, 0.5), (0.8, 0.5)]:
        lat, lon = s + (n - s) * f[0], w + (e - w) * f[1]
        best = next((name for name, polys in lands if any(b[0] <= lon <= b[2] and b[1] <= lat <= b[3] and inside(lon, lat, p) for b, p in polys)), None)
        if best:
            break
    if best:
        m["land"] = best
    else:
        miss += 1
json.dump(idx, open(a.index, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print(f"{len(idx['maps']) - miss} Karten zugeordnet, {miss} ohne Bundesland")
