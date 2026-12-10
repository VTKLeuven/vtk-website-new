#!/usr/bin/env python3
"""
De weg van de bus tussen twee haltes, uit de GTFS van De Lijn.

De Kern Open Data van De Lijn geeft geen vorm van een rit; de GTFS wel (shapes.txt).
Dit script leest die en schrijft per stuk tussen twee opeenvolgende haltes de weg als
gecodeerde polyline (precisie 5) naar `lib/delijn/shapes.json`:
`{ "<haltenummer>-<haltenummer>": "<polyline>" }`. `busPath` in `lib/delijn/map.ts`
neemt die stukken; wat er niet in staat, volgt de straat zoals voorheen.

Gebruik (de zip is ~180 MB; mobilitydatabase.org bewaart de officiële feed, mdb-3689):
    curl -o /tmp/delijn.zip https://files.mobilitydatabase.org/mdb-3689/latest.zip
    python3 scripts/delijn-shapes.py /tmp/delijn.zip
Draai het opnieuw wanneer De Lijn in Leuven een lijn omlegt.
"""
import csv
import io
import json
import math
import sys
import zipfile
from pathlib import Path

# Heel Vlaanderen (~1,5 MB): ook de bus thuis, bij het station waar je uitstapt. Wordt het
# te groot, beperk dan tot Leuven: (50.80, 50.96) en (4.58, 4.85).
LAT = (49.0, 52.0)
LON = (2.0, 7.0)
OUT = Path(__file__).resolve().parent.parent / "lib" / "delijn" / "shapes.json"
TOLERANCE = 3.0  # meter, voor het vereenvoudigen


def inside(lat, lon):
    return LAT[0] <= lat <= LAT[1] and LON[0] <= lon <= LON[1]


def rows(archive, name):
    with archive.open(name) as raw:
        yield from csv.DictReader(io.TextIOWrapper(raw, encoding="utf-8-sig"))


def meters(a, b):
    x = math.radians(b[1] - a[1]) * math.cos(math.radians((a[0] + b[0]) / 2))
    y = math.radians(b[0] - a[0])
    return math.hypot(x, y) * 6_371_000


def simplify(points, tolerance):
    """Douglas-Peucker in meter."""
    if len(points) < 3:
        return points
    keep = [False] * len(points)
    keep[0] = keep[-1] = True
    stack = [(0, len(points) - 1)]
    while stack:
        a, b = stack.pop()
        best, at = 0.0, -1
        for i in range(a + 1, b):
            d = segment_distance(points[i], points[a], points[b])
            if d > best:
                best, at = d, i
        if best > tolerance and at > 0:
            keep[at] = True
            stack += [(a, at), (at, b)]
    return [p for p, k in zip(points, keep) if k]


def segment_distance(p, a, b):
    lat0 = math.radians(a[0])
    ax, ay = 0.0, 0.0
    bx = math.radians(b[1] - a[1]) * math.cos(lat0) * 6_371_000
    by = math.radians(b[0] - a[0]) * 6_371_000
    px = math.radians(p[1] - a[1]) * math.cos(lat0) * 6_371_000
    py = math.radians(p[0] - a[0]) * 6_371_000
    dx, dy = bx - ax, by - ay
    length = dx * dx + dy * dy
    t = 0.0 if length == 0 else max(0.0, min(1.0, ((px - ax) * dx + (py - ay) * dy) / length))
    return math.hypot(px - ax - t * dx, py - ay - t * dy)


def encode(points):
    out, last = [], (0, 0)
    for lat, lon in points:
        now = (round(lat * 1e5), round(lon * 1e5))
        for value in (now[0] - last[0], now[1] - last[1]):
            value = ~(value << 1) if value < 0 else value << 1
            while value >= 0x20:
                out.append(chr((0x20 | (value & 0x1F)) + 63))
                value >>= 5
            out.append(chr(value + 63))
        last = now
    return "".join(out)


def project(shape, stops):
    """Per halte de index van het dichtste punt op de vorm, nooit terug (een ring komt twee keer langs)."""
    found, start = [], 0
    for stop in stops:
        best, at = float("inf"), None
        for i in range(start, len(shape)):
            d = meters(shape[i], stop)
            if d < best:
                best, at = d, i
            # Dichtbij gevonden en het loopt weer weg: dat is deze doortocht.
            if best < 40 and d > best + 200:
                break
        if at is None:
            return None
        found.append((at, best))
        start = at
    return found


def main(path):
    archive = zipfile.ZipFile(path)
    stops = {}
    for row in rows(archive, "stops.txt"):
        if row["location_type"] not in ("", "0") or not row["stop_code"]:
            continue
        lat, lon = float(row["stop_lat"]), float(row["stop_lon"])
        stops[row["stop_id"]] = (row["stop_code"], lat, lon, inside(lat, lon))
    print(f"{len(stops)} haltes, {sum(1 for s in stops.values() if s[3])} in het gebied", file=sys.stderr)

    shape_of = {}
    for row in rows(archive, "trips.txt"):
        if row["shape_id"]:
            shape_of[row["trip_id"]] = row["shape_id"]

    # Per vorm één rit met haar haltes; enkel ritten die in het gebied stoppen.
    claimed, sequences = set(), {}
    trip, seq = None, []

    def close():
        if trip is None or not seq:
            return
        shape = shape_of.get(trip)
        if not shape or shape in claimed:
            return
        ordered = [stop for _, stop in sorted(seq)]
        if sum(1 for stop in ordered if stops.get(stop, (0, 0, 0, False))[3]) >= 2:
            claimed.add(shape)
            sequences[shape] = ordered

    for row in rows(archive, "stop_times.txt"):
        if row["trip_id"] != trip:
            close()
            trip, seq = row["trip_id"], []
        seq.append((int(row["stop_sequence"]), row["stop_id"]))
    close()
    print(f"{len(sequences)} vormen", file=sys.stderr)

    points = {shape: [] for shape in sequences}
    for row in rows(archive, "shapes.txt"):
        bucket = points.get(row["shape_id"])
        if bucket is not None:
            bucket.append((int(row["shape_pt_sequence"]), float(row["shape_pt_lat"]), float(row["shape_pt_lon"])))

    legs, skipped = {}, 0
    for shape, ordered in sequences.items():
        line = [(lat, lon) for _, lat, lon in sorted(points[shape])]
        known = [stop for stop in ordered if stop in stops]
        if len(line) < 2 or len(known) < 2:
            continue
        where = project(line, [stops[stop][1:3] for stop in known])
        if where is None:
            continue
        for k in range(len(known) - 1):
            a, b = stops[known[k]], stops[known[k + 1]]
            if not (a[3] and b[3]):
                continue
            key = f"{a[0]}-{b[0]}"
            if key in legs:
                continue
            (ia, da), (ib, db) = where[k], where[k + 1]
            # Een halte die niet op de vorm ligt: dat stuk niet.
            if da > 60 or db > 60 or ib < ia:
                skipped += 1
                continue
            piece = line[ia : ib + 1]
            if len(piece) < 2:
                continue
            legs[key] = encode(simplify(piece, TOLERANCE))
    OUT.write_text(json.dumps(legs, separators=(",", ":"), sort_keys=True) + "\n")
    print(f"{len(legs)} stukken ({skipped} overgeslagen), {OUT.stat().st_size // 1024} kB naar {OUT}", file=sys.stderr)


if __name__ == "__main__":
    main(sys.argv[1])
