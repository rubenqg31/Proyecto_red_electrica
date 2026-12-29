"""Downloads the regulated household electricity price (PVPC) from ESIOS.

Usage: python3 tools/fetch_pvpc.py 2026 docs/pvpc-2026.json

The output has one list of hourly prices (EUR/MWh, before taxes) per day.
ESIOS refuses many requests in a row, so this goes slowly: a year takes about
20 minutes. It saves every day. If it stops, run it again to continue.
"""

import datetime
import json
import os
import sys
import time
import urllib.error
import urllib.request

URL = "https://api.esios.ree.es/archives/70/download_json?date={}"
PAUSE = 3
RETRY_AFTER = (30, 60, 120)


def fetch_day(day):
    with urllib.request.urlopen(URL.format(day), timeout=60) as answer:
        rows = json.load(answer).get("PVPC")
    if not rows:
        return None
    if len(rows) not in (23, 24, 25):
        raise RuntimeError(f"{len(rows)} hours on {day}")
    # PCB is the price in mainland Spain, the Balearic and the Canary Islands.
    return [float(row["PCB"].replace(",", ".")) for row in rows]


def fetch_with_patience(day):
    for wait in RETRY_AFTER:
        try:
            return fetch_day(day)
        except urllib.error.URLError as error:
            print(f"{day}: {error}. Waiting {wait} s.", flush=True)
            time.sleep(wait)
    return fetch_day(day)


def main():
    year, path = int(sys.argv[1]), sys.argv[2]
    data = {"source": "ESIOS", "unit": "EUR/MWh", "start": f"{year}-01-01", "days": []}
    if os.path.exists(path):
        with open(path) as file:
            data = json.load(file)

    day = datetime.date(year, 1, 1) + datetime.timedelta(days=len(data["days"]))
    while day.year == year and day <= datetime.date.today():
        try:
            prices = fetch_with_patience(day)
        except urllib.error.URLError as error:
            sys.exit(f"Stopped at {day}: {error}. Run the same command later to continue.")
        if prices is None:
            sys.exit(f"Stopped at {day}: there are no prices.")
        data["days"].append(prices)
        with open(path, "w") as file:
            json.dump(data, file, separators=(",", ":"))
        print(f"{day}: ok", flush=True)
        day += datetime.timedelta(days=1)
        time.sleep(PAUSE)
    print("Done.")


if __name__ == "__main__":
    main()
