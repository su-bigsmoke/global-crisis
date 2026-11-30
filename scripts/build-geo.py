#!/usr/bin/env python3
"""Build GLOBAL CRISIS geography data from Natural Earth.

Input : Natural Earth Admin 0 Countries 1:50m GeoJSON (public domain)
        https://github.com/nvkelso/natural-earth-vector  geojson/ne_50m_admin_0_countries.geojson
Output: shared/geo/countries.json   country metadata used by server and client
        public/geo/world.json       pre-projected Equal Earth SVG paths for the client map

Usage : python3 -I scripts/build-geo.py PATH/TO/ne_50m_admin_0_countries.geojson

Only the Python standard library is used so the script runs anywhere.
"""
import json
import math
import os
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WIDTH = 2000.0
SIMPLIFY = 0.35          # Douglas-Peucker tolerance in map units (map is 2000 wide)
TINY_AREA = 40.0         # map units^2; smaller countries get a clickable marker

# ---------------------------------------------------------------- projection
A1, A2, A3, A4 = 1.340264, -0.081106, 0.000893, 0.003796
M = math.sqrt(3) / 2


def equal_earth_raw(lon, lat):
    lam = math.radians(lon)
    phi = math.radians(lat)
    theta = math.asin(M * math.sin(phi))
    t2 = theta * theta
    t6 = t2 * t2 * t2
    x = lam * math.cos(theta) / (M * (A1 + 3 * A2 * t2 + t6 * (7 * A3 + 9 * A4 * t2)))
    y = theta * (A1 + A2 * t2 + t6 * (A3 + A4 * t2))
    return x, y


XMAX, _ = equal_earth_raw(180, 0)
_, YMAX = equal_earth_raw(0, 90)
SCALE = WIDTH / (2 * XMAX)
HEIGHT = 2 * YMAX * SCALE


def project(lon, lat):
    x, y = equal_earth_raw(lon, lat)
    return ((x + XMAX) * SCALE, (YMAX - y) * SCALE)


# ---------------------------------------------------------------- geometry helpers
def dp(points, tol):
    """Iterative Douglas-Peucker."""
    if len(points) < 3:
        return points[:]
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    tol2 = tol * tol
    while stack:
        a, b = stack.pop()
        ax, ay = points[a]
        bx, by = points[b]
        dx, dy = bx - ax, by - ay
        seg = dx * dx + dy * dy
        best, idx = -1.0, -1
        for i in range(a + 1, b):
            px, py = points[i]
            if seg == 0:
                d = (px - ax) ** 2 + (py - ay) ** 2
            else:
                t = max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / seg))
                d = (px - ax - t * dx) ** 2 + (py - ay - t * dy) ** 2
            if d > best:
                best, idx = d, i
        if best > tol2 and idx > 0:
            keep[idx] = True
            stack.append((a, idx))
            stack.append((idx, b))
    return [p for p, k in zip(points, keep) if k]


def ring_area(pts):
    s = 0.0
    for i in range(len(pts)):
        x1, y1 = pts[i]
        x2, y2 = pts[(i + 1) % len(pts)]
        s += x1 * y2 - x2 * y1
    return abs(s) / 2


def fmt(v):
    s = f"{v:.1f}"
    return s[:-2] if s.endswith(".0") else s


def to_path(rings, closed=True):
    out = []
    for pts in rings:
        if len(pts) < 2:
            continue
        x0, y0 = round(pts[0][0], 1), round(pts[0][1], 1)
        parts = [f"M{fmt(x0)} {fmt(y0)}"]
        px, py = x0, y0
        for x, y in pts[1:]:
            x, y = round(x, 1), round(y, 1)
            dx, dy = round(x - px, 1), round(y - py, 1)
            if dx == 0 and dy == 0:
                continue
            parts.append(f"l{fmt(dx)} {fmt(dy)}")
            px, py = x, y
        if closed:
            parts.append("z")
        out.append("".join(parts))
    return "".join(out)


def polygons_of(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"]]
    if geom["type"] == "MultiPolygon":
        return geom["coordinates"]
    raise ValueError(geom["type"])


# ---------------------------------------------------------------- naming
NAME_OVERRIDES = {
    "US": "United States", "RU": "Russia", "KR": "South Korea", "KP": "North Korea",
    "LA": "Laos", "SY": "Syria", "IR": "Iran", "VN": "Vietnam", "BO": "Bolivia",
    "VE": "Venezuela", "TZ": "Tanzania", "MD": "Moldova", "BN": "Brunei",
    "CD": "DR Congo", "CG": "Republic of the Congo", "CZ": "Czechia", "MK": "North Macedonia",
    "SZ": "Eswatini", "CV": "Cabo Verde", "CI": "Côte d'Ivoire", "TL": "Timor-Leste",
    "FM": "Micronesia", "VA": "Vatican City", "PS": "Palestine", "GM": "Gambia",
    "BS": "Bahamas", "X-CYN": "Northern Cyprus", "X-SOL": "Somaliland",
    "X-KAS": "Siachen Glacier", "X-IOA": "Australian Indian Ocean Territories",
    "X-ATC": "Ashmore and Cartier Islands", "EH": "Western Sahara", "AQ": "Antarctica",
}


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    src = json.load(open(sys.argv[1], encoding="utf-8"))
    regions = json.load(open(os.path.join(ROOT, "shared", "regions.json"), encoding="utf-8"))

    member_region, assoc_region = {}, {}
    for r in regions["regions"]:
        for c in r["members"]:
            assert c not in member_region, f"{c} in two regions"
            member_region[c] = r["id"]
        for c in r["associated"]:
            assert c not in assoc_region and c not in member_region, f"{c} duplicated"
            assoc_region[c] = r["id"]
    overrides = regions["statusOverrides"]
    unassigned = set(regions["unassigned"])

    gdp_values = []
    countries, paths = [], {}
    seg_owner = {}   # border segment -> set of country ids (land adjacency)
    region_rings = {r["id"]: [] for r in regions["regions"]}
    seen = set()

    for feat in src["features"]:
        p = feat["properties"]
        a3 = p["ADM0_A3"]
        iso2 = p["ISO_A2_EH"]
        cid = iso2 if iso2 not in ("-99", None) and a3 not in ("IOA", "ATC") else f"X-{a3}"
        assert cid not in seen, f"duplicate id {cid}"
        seen.add(cid)
        iso3 = p["ISO_A3_EH"] if p["ISO_A3_EH"] not in ("-99", None) else None
        isoN = p["ISO_N3_EH"] if p["ISO_N3_EH"] not in ("-99", None) else None

        if cid in member_region:
            region, status = member_region[cid], "un_member"
        elif cid in assoc_region:
            region, status = assoc_region[cid], overrides.get(cid, "dependency")
        elif cid in unassigned:
            region, status = None, "unassigned" if cid == "AQ" else "dependency"
        else:
            raise SystemExit(f"Unmapped feature {cid} {p['NAME']}")

        polys = polygons_of(feat["geometry"])
        proj_rings, area = [], 0.0
        minx = miny = float("inf")
        maxx = maxy = float("-inf")
        biggest = None
        for poly in polys:
            for k, ring in enumerate(poly):
                pts = [project(lon, lat) for lon, lat in ring]
                for i in range(len(ring) - 1):
                    a = (round(ring[i][0], 4), round(ring[i][1], 4))
                    b = (round(ring[i + 1][0], 4), round(ring[i + 1][1], 4))
                    if a != b:
                        seg_owner.setdefault((a, b) if a < b else (b, a), set()).add(cid)
                if region:
                    region_rings[region].append(ring)
                simp = dp(pts, SIMPLIFY)
                a = ring_area(pts)
                if k == 0:
                    area += a
                    if biggest is None or a > biggest[0]:
                        xs = [q[0] for q in pts]
                        ys = [q[1] for q in pts]
                        biggest = (a, simp if len(simp) >= 4 else pts, (min(xs), min(ys), max(xs), max(ys)))
                if len(simp) >= 4 and ring_area(simp) > 0.05:
                    proj_rings.append(simp)
                for x, y in pts:
                    minx, maxx = min(minx, x), max(maxx, x)
                    miny, maxy = min(miny, y), max(maxy, y)
        if not proj_rings and biggest:
            proj_rings = [biggest[1]]
        paths[cid] = to_path(proj_rings)

        lx, ly = project(p["LABEL_X"], p["LABEL_Y"])
        gdp = p.get("GDP_MD") or 0
        if status == "un_member":
            gdp_values.append(gdp)
        countries.append({
            "id": cid,
            "iso2": iso2 if iso2 not in ("-99", None) else None,
            "iso3": iso3,
            "isoNumeric": isoN,
            "adm0": a3,
            "name": NAME_OVERRIDES.get(cid, p["NAME_LONG"] or p["NAME"]),
            "formalName": p.get("FORMAL_EN") or None,
            "sovereign": p["SOVEREIGNT"],
            "status": status,
            "playable": status == "un_member",
            "region": region,
            "continent": p["CONTINENT"],
            "population": p.get("POP_EST") or 0,
            "gdpMillionsUsd": gdp,
            "gdpYear": p.get("GDP_YEAR"),
            "label": [round(lx, 1), round(ly, 1)],
            "bbox": [round(minx, 1), round(miny, 1), round(maxx, 1), round(maxy, 1)],
            "mainBbox": [round(v, 1) for v in biggest[2]],
            "tiny": area < TINY_AREA,
        })

    neighbors = {}
    for owners in seg_owner.values():
        if len(owners) > 1:
            for o in owners:
                neighbors.setdefault(o, set()).update(owners - {o})
    for c in countries:
        c["neighbors"] = sorted(neighbors.get(c["id"], []))

    missing = [c for c in member_region if c not in seen]
    assert not missing, f"UN members missing from data: {missing}"

    # Economic weight 1-5 from GDP quintiles of UN members.
    qs = sorted(gdp_values)
    cuts = [qs[int(len(qs) * f)] for f in (0.2, 0.4, 0.6, 0.8)]
    for c in countries:
        g = c["gdpMillionsUsd"]
        c["economicWeight"] = 1 + sum(g >= q for q in cuts) if c["playable"] else 0

    # Region outlines: boundary segments that belong to exactly one ring of the region.
    outlines, centroids = {}, {}
    for rid, rings in region_rings.items():
        counts = {}
        segs = []
        for ring in rings:
            for i in range(len(ring) - 1):
                a = (round(ring[i][0], 5), round(ring[i][1], 5))
                b = (round(ring[i + 1][0], 5), round(ring[i + 1][1], 5))
                if a == b:
                    continue
                key = (a, b) if a < b else (b, a)
                counts[key] = counts.get(key, 0) + 1
                segs.append((a, b))
        boundary = [s for s in segs if counts[(s[0], s[1]) if s[0] < s[1] else (s[1], s[0])] == 1]
        nxt = {}
        for a, b in boundary:
            nxt.setdefault(a, []).append(b)
        lines = []
        used = set()
        for a, b in boundary:
            if (a, b) in used:
                continue
            line = [a, b]
            used.add((a, b))
            cur = b
            while True:
                cands = [n for n in nxt.get(cur, []) if (cur, n) not in used]
                if not cands:
                    break
                n = cands[0]
                used.add((cur, n))
                line.append(n)
                cur = n
                if n == line[0]:
                    break
            lines.append(line)
        proj = [dp([project(*pt) for pt in line], SIMPLIFY) for line in lines]
        outlines[rid] = to_path([l for l in proj if len(l) >= 2], closed=False)

    by_id = {c["id"]: c for c in countries}
    for r in regions["regions"]:
        mem = [by_id[m] for m in r["members"]]
        w = sum(max(m["population"], 1) ** 0.5 for m in mem)
        centroids[r["id"]] = [
            round(sum(m["label"][0] * max(m["population"], 1) ** 0.5 for m in mem) / w, 1),
            round(sum(m["label"][1] * max(m["population"], 1) ** 0.5 for m in mem) / w, 1),
        ]

    # Sphere outline (ocean background) and a 30-degree graticule.
    left = [project(-180, lat) for lat in range(-90, 91)]
    right = [project(180, lat) for lat in range(90, -91, -1)]
    sphere = to_path([left + right])
    grat = []
    for lon in range(-180, 181, 30):
        grat.append([project(lon, lat) for lat in range(-90, 91, 2)])
    for lat in range(-60, 61, 30):
        grat.append([project(lon, lat) for lon in range(-180, 181, 2)])
    graticule = to_path(grat, closed=False)

    countries.sort(key=lambda c: c["id"])
    os.makedirs(os.path.join(ROOT, "shared", "geo"), exist_ok=True)
    os.makedirs(os.path.join(ROOT, "public", "geo"), exist_ok=True)
    meta = {
        "source": "Natural Earth Admin 0 Countries 1:50m v5.1.1 (public domain)",
        "projection": "Equal Earth",
        "width": WIDTH,
        "height": round(HEIGHT, 1),
        "regionCentroids": centroids,
        "countries": countries,
    }
    with open(os.path.join(ROOT, "shared", "geo", "countries.json"), "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, separators=(",", ":"))
    world = {
        "width": WIDTH,
        "height": round(HEIGHT, 1),
        "sphere": sphere,
        "graticule": graticule,
        "countries": paths,
        "regionOutlines": outlines,
    }
    with open(os.path.join(ROOT, "public", "geo", "world.json"), "w", encoding="utf-8") as f:
        json.dump(world, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(countries)} features, {sum(c['playable'] for c in countries)} playable, "
          f"map {WIDTH:.0f}x{HEIGHT:.1f}")


if __name__ == "__main__":
    main()
