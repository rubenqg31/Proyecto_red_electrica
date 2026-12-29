"""Hourly output of 1 kWp of solar panels in several Spanish cities.

Usage: python3 tools/fetch_solar.py docs      (needs: pip install numpy numcodecs)

Writes solar-<city>.json with one list of hours per local day, in Wh per kWp.
Irradiance: NASA POWER (CERES SYN1deg, 1 degree cells), measured hour by hour,
so it has the real clouds of the same days as the prices. The data arrive about
three months late: hours not published yet are copied from one year before.
"""
import json
import sys
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

import numcodecs
import numpy as np

STORE = ("https://nasa-power.s3.us-west-2.amazonaws.com/syn1deg/temporal/"
         "power_syn1deg_hourly_temporal_utc.zarr")
CITIES = {
    "madrid": (40.4, -3.7), "barcelona": (41.4, 2.1), "valencia": (39.5, -0.4),
    "sevilla": (37.4, -6.0), "zaragoza": (41.65, -0.9), "bilbao": (43.2, -2.9),
    "coruna": (43.3, -8.4), "palma": (39.6, 2.9),
}
YEARS = (2025, 2026)
TILT = np.radians(30)  # panels face south
ALBEDO = 0.2
# Share of the ideal output that reaches the home, after heat, dirt, wiring and
# the inverter.
PERFORMANCE = 0.78


def read(path):
    with urllib.request.urlopen(f"{STORE}/{path}", timeout=60) as answer:
        return answer.read()


meta = json.loads(read(".zmetadata"))["metadata"]


def read_chunk(name, *index):
    info = meta[f"{name}/.zarray"]
    data = numcodecs.get_codec(info["compressor"]).decode(
        read(f"{name}/" + ".".join(map(str, index))))
    for item in reversed(info["filters"] or []):
        data = numcodecs.get_codec(item).decode(data)
    return np.frombuffer(data, info["dtype"]).reshape(info["chunks"])


def read_place(name, lat, lon):
    """Hourly values of the last chunk of time, for one cell."""
    info = meta[f"{name}/.zarray"]
    t, y, x = info["chunks"]
    last = (info["shape"][0] - 1) // t
    return read_chunk(name, last, lat // y, lon // x)[: info["shape"][0] - last * t,
                                                      lat % y, lon % x]


def sun_on_panel(hours, lat, lon):
    """Mean over each UTC hour of the cosine of the angle between the sun and the
    panel, 0 when the sun is behind it or below the horizon."""
    minutes = np.arange(2.5, 60, 5) / 60
    days = (hours[:, None] + minutes) / 24  # since 2000-12-31 00:00 UTC
    n = days + 364.5  # since J2000, noon on 2000-01-01
    mean = np.radians((280.460 + 0.9856474 * n) % 360)
    anomaly = np.radians((357.528 + 0.9856003 * n) % 360)
    ecliptic = mean + np.radians(1.915 * np.sin(anomaly) + 0.020 * np.sin(2 * anomaly))
    tilt = np.radians(23.439)
    declination = np.arcsin(np.sin(tilt) * np.sin(ecliptic))
    ascension = np.arctan2(np.cos(tilt) * np.sin(ecliptic), np.cos(ecliptic))
    sidereal = np.radians((280.46062 + 360.98564737 * n + lon) % 360)
    angle = sidereal - ascension
    phi = np.radians(lat)
    zenith = np.sin(phi) * np.sin(declination) + np.cos(phi) * np.cos(declination) * np.cos(angle)
    # A south-facing panel sees the sun as a flat one would at latitude - tilt.
    panel = (np.sin(phi - TILT) * np.sin(declination)
             + np.cos(phi - TILT) * np.cos(declination) * np.cos(angle))
    return np.where(zenith > 0, panel, 0).clip(0).mean(1)


def main(folder):
    lats, lons = read_chunk("lat", 0), read_chunk("lon", 0)
    total = meta["time/.zarray"]["shape"][0]
    size = meta["time/.zarray"]["chunks"][0]
    time = np.concatenate([read_chunk("time", i) for i in range(-(-total // size))])[:total]
    span = meta["ALLSKY_SFC_SW_DNI/.zarray"]["chunks"][0]
    time = time[(total - 1) // span * span:]
    epoch = datetime(2000, 12, 31, tzinfo=timezone.utc)
    madrid = ZoneInfo("Europe/Madrid")

    for city, (lat, lon) in CITIES.items():
        y, x = int(np.abs(lats - lat).argmin()), int(np.abs(lons - lon).argmin())
        direct, diffuse, flat = (read_place(f"ALLSKY_SFC_SW_{k}", y, x)
                                 for k in ("DNI", "DIFF", "DWN"))
        panel = sun_on_panel(time, lat, lon)
        power = PERFORMANCE * (direct * panel + diffuse * (1 + np.cos(TILT)) / 2
                               + flat * ALBEDO * (1 - np.cos(TILT)) / 2)
        output = {int(t): p for t, p in zip(time, power) if np.isfinite(p)}

        years = {}
        for year in YEARS:
            days, copied = [], 0
            day = datetime(year, 1, 1)
            while day.year == year:
                start = day.replace(tzinfo=madrid).astimezone(timezone.utc)
                end = (day + timedelta(1)).replace(tzinfo=madrid).astimezone(timezone.utc)
                first = int((start - epoch).total_seconds() // 3600)
                hours = []
                for t in range(first, first + int((end - start).total_seconds() // 3600)):
                    if t not in output:
                        copied += 1
                        t -= 365 * 24
                    hours.append(round(float(output[t])))
                days.append(hours)
                day += timedelta(1)
            years[year] = days
            print(f"{city} {year}: {sum(map(sum, days)) / 1000:.0f} kWh per kWp, "
                  f"{copied} hours copied from {year - 1}")
        text = json.dumps({"source": "NASA POWER, CERES SYN1deg", "unit": "Wh/kWp", "years": years},
                          separators=(",", ":"))
        (Path(folder) / f"solar-{city}.json").write_text(text + "\n")


if __name__ == "__main__":
    main(sys.argv[1])
