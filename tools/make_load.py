"""Hourly consumption of an average Spanish home, from the official profile.

Usage: pdftotext -layout BOE-A-2025-27012.pdf profile.txt
       python3 tools/make_load.py profile.txt 2026 docs/load-2026.json

The profile (column P2.0TD of annex III) is published every December in the
BOE: BOE-A-2024-27398 for 2025 and BOE-A-2025-27012 for 2026. The output has one
list of hours per local day, in Wh for a home that uses 1,000 kWh a year.
"""
import json
import re
import sys
from datetime import date, timedelta

ROW = re.compile(r"^ *(\d{1,2}) +(\d{1,2}) +(\d{1,2}) +(0,0\d+) ")


def main(source, year, output):
    days = {}
    for line in open(source, encoding="utf-8"):
        if row := ROW.match(line):
            day = date(year, int(row[1]), int(row[2]))
            days.setdefault(day, []).append(float(row[4].replace(",", ".")))
    expected = [date(year, 1, 1) + timedelta(d) for d in range(len(days))]
    if sorted(days) != expected or expected[-1] != date(year, 12, 31):
        raise SystemExit("days are missing")
    lengths = [len(days[d]) for d in expected]
    if sorted(lengths)[:2] != [23, 24] or sorted(lengths)[-2:] != [24, 25]:
        raise SystemExit("clock changes are wrong")
    if abs(sum(map(sum, days.values())) - 1) > 1e-6:
        raise SystemExit("the profile does not add up to 1")
    data = {"source": "BOE, P2.0TD profile", "unit": "Wh per 1000 kWh a year",
            "days": [[round(share * 1e6, 1) for share in days[d]] for d in expected]}
    with open(output, "w") as file:
        json.dump(data, file, separators=(",", ":"))
        file.write("\n")


if __name__ == "__main__":
    main(sys.argv[1], int(sys.argv[2]), sys.argv[3])
