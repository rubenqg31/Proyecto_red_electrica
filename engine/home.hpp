#pragma once

#include <vector>

#include "battery.hpp"
#include "storage_model.hpp"

// Units: kWh and EUR/kWh.
struct HomePeriod {
    double buy_price;
    double sell_price;
    double load;   // kWh used by the home
    double solar;  // kWh produced by the panels
    double hours;
    double toll = 0;  // part of buy_price that exports can never cancel
};

struct HomeRun {
    std::vector<double> charge;  // one more value than periods
    std::vector<double> grid;    // > 0 imported, < 0 exported
    double cost = 0;             // imports minus exports, with no billing cap
};

// Money earned (negative if spent) when grid kWh are imported or exported.
double settle(const HomePeriod& period, double grid);

HomeRun run_without_battery(const std::vector<HomePeriod>& periods);

// What a home battery does by default: it stores any surplus and gives it back
// as soon as the home needs it. It looks at no price and never trades with the
// grid, so it needs no forecast.
HomeRun run_self_consumption(const Battery& battery, const std::vector<HomePeriod>& periods,
                             double initial_charge = 0);

// Cheapest use of the battery with prices, load and sunshine all known, so it
// is an upper bound on the real saving. The battery may charge from the grid
// and may export.
HomeRun plan_home(const Battery& battery, const std::vector<HomePeriod>& periods,
                  double initial_charge = 0, int nodes = 201);

// Total cost when, in each bill, exports can cancel the energy that was imported
// but not its tolls, and never pay out (Spain's simplified compensation, Real
// Decreto 244/2019, article 14). bill[t] is the bill that period t belongs to:
// 0, 1, 2... plan_home ignores this cap, so with a cap that binds its plan may
// not be the best one.
double capped_cost(const std::vector<HomePeriod>& periods, const HomeRun& run,
                   const std::vector<int>& bill);
