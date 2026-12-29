"""Downloads a year of Spanish day-ahead prices from OMIE.

Usage: python3 tools/fetch_prices.py 2025 docs/prices-2025.json

The output has one list of prices (EUR/MWh) per day. The length of the list
gives the length of the periods: about 24 means hourly, about 96 means 15 min.
In the current year, it stops at the last day already published.
"""

import datetime
import json
import sys
import time
import urllib.error
import urllib.request

URL = "https://www.omie.es/es/file-download?parents=marginalpdbc&filename=marginalpdbc_{:%Y%m%d}.{}"


def fetch_day(day):
    """Returns the prices of a day, or None if there are none."""
    # When a day is published again, only the newest version can be downloaded.
    for version in range(1, 6):
        try:
            with urllib.request.urlopen(URL.format(day, version), timeout=60) as answer:
                text = answer.read().decode("latin-1")
        except urllib.error.HTTPError as error:
            if error.code != 404:
                raise
            continue
        if text.startswith("MARGINALPDBC"):
            break
    else:
        return None

    rows = [line.split(";") for line in text.splitlines() if line.startswith(str(day.year))]
    if [int(row[3]) for row in rows] != list(range(1, len(rows) + 1)):
        raise RuntimeError(f"missing periods on {day}")
    if len(rows) not in (23, 24, 25, 92, 96, 100):
        raise RuntimeError(f"{len(rows)} periods on {day}")
    return [float(row[5]) for row in rows]


def main():
    year, path = int(sys.argv[1]), sys.argv[2]
    day, days = datetime.date(year, 1, 1), []
    while day.year == year:
        prices = fetch_day(day)
        if prices is None:
            # A gap in the middle of a year is an error, not the end of the data.
            if day <= datetime.date.today():
                raise RuntimeError(f"no prices for {day}")
            break
        days.append(prices)
        day += datetime.timedelta(days=1)
        time.sleep(0.05)
    data = {"source": "OMIE", "unit": "EUR/MWh", "start": f"{year}-01-01", "days": days}
    with open(path, "w") as file:
        json.dump(data, file, separators=(",", ":"))


if __name__ == "__main__":
    main()
