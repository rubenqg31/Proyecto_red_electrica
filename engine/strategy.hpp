#pragma once

#include <functional>
#include <vector>

#include "battery.hpp"

using Day = std::vector<MarketPeriod>;

// Predicts the prices of a day with the given period lengths. It receives a
// copy of the past days only, so it cannot look at a price that was not known.
using Forecast =
    std::function<std::vector<double>(const std::vector<Day>& past, const std::vector<double>& hours)>;

// Average price at the same clock time over the last days.
Forecast average_of_last_days(int days);

struct StrategyRun {
    std::vector<double> charge;  // one more value than periods in all days
    double money = 0;
};

// Trades one day at a time without knowing its prices, as in the day-ahead
// market: the whole schedule of a day is fixed using the prices of earlier
// days, and is then settled at the real prices. Each schedule looks two days
// ahead, so that charge left at midnight has a value. The battery does nothing
// on the first day, when there is no history.
StrategyRun run_day_ahead(const Battery& battery, const std::vector<Day>& days,
                          const Forecast& forecast, int nodes = 201);
