# Proyecto_red_electrica

When is it worth charging something that stores energy, and how much money does
it make or save? One C++ engine answers that question for three cases:

- **Industrial battery**: profit from buying and selling in the Spanish
  day-ahead market, with and without knowing future prices.
- **Electric water heater**: the cheapest hours to heat the tank without anyone
  having a cold shower.
- **Home with solar panels**: whether a battery pays off. The answer can be no.

The site in `docs/` has a cover, which explains why the price changes every hour,
and one page for each case. The engine runs in the browser, compiled to
WebAssembly.

## Build and test

You need CMake and a C++17 compiler.

```
cmake -S . -B build
cmake --build build
./build/engine_tests
```

To see the page, run `python3 -m http.server -d docs` and open
http://localhost:8000. After changing the engine, run `web/build.sh`, which needs
[Emscripten](https://emscripten.org), to update `docs/engine.js`.

Prices come from [OMIE](https://www.omie.es), the market operator:
`python3 tools/fetch_prices.py 2026 docs/prices-2026.json`. Household prices (PVPC)
come from [ESIOS](https://www.esios.ree.es), with `tools/fetch_pvpc.py`. The solar
home also uses hourly sunshine from [NASA POWER](https://power.larc.nasa.gov)
(`tools/fetch_solar.py`) and the official consumption profile published in the
BOE (`tools/make_load.py`).

## How it works

The optimizer uses dynamic programming. It starts at the last period and works
backwards, computing how much each state of charge is worth. It then walks
forward from the real initial state, always taking the best option.

It only sees a `StorageModel`: which states can be reached, and how much money
each move makes. That is why the same code plans a battery, a tank and a home.

| File in `engine/` | Purpose |
| --- | --- |
| `storage_model`, `optimizer` | Generic planner, with all prices known |
| `battery` | Rules of the battery |
| `strategy` | Trades a day at a time without knowing its prices |
| `water_heater` | Tank, optimal plan, thermostat and fixed timer |
| `home` | Solar panels, load, battery and the monthly export cap |

## How far to trust it

With Spanish prices for 2025, a 1 MW / 4 MWh battery with 85 % round-trip
efficiency would have earned at most about 123,600 EUR. The optimizer reaches
123,562 EUR. A separate linear program, which relaxes one rule and so can only
be too optimistic, gives 123,602 EUR.

Without knowing the prices, using the average of the previous seven days, the
same battery earns about 113,700 EUR.

Main assumptions:

- The battery does not change the market price. Grid fees, taxes, battery wear
  and other markets are ignored.
- The water in the tank has one uniform temperature.
- The home battery stores any surplus and gives it back as soon as it is needed,
  without looking at prices. The load is that of an average home, and the
  sunshine covers cells about 100 km wide.
- Sunshine arrives about three months late. Until then, the last months of 2026
  use that of 2025.
