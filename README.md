# Proyecto_red_electrica

When is it worth charging something that stores energy, and how much money does
it make or save? One C++ engine answers that question for three cases:

- **Industrial battery**: profit from buying and selling in the Spanish
  day-ahead market, with and without knowing future prices.
- **Electric water heater**: the cheapest hours to heat the tank without anyone
  having a cold shower.
- **Home with solar panels**: whether a battery pays off. The answer can be no.

The web page is the next step. The engine will run in the browser, compiled to
WebAssembly.

## Build and test

You need CMake and a C++17 compiler.

```
cmake -S . -B build
cmake --build build
./build/engine_tests
```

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
- For the home, load and sunshine are known in advance, so the saving is an
  upper bound.
