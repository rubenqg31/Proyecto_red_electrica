// C interface between the solar home and JavaScript.

#include <algorithm>
#include <exception>
#include <vector>

#include "home.hpp"

extern "C" {

// One home for a year of hours: without a battery, with one that follows the
// default rule, and with one that knows every price, the load and the sunshine.
//
// prices has three blocks of count values, in EUR/kWh: buy, sell and toll (the
// part of buy that exports cannot cancel). energy has two, in kWh: load and
// solar. bill has the bill of each hour. power is in kW and capacity in kWh.
//
// cost receives the three yearly costs, after the cap of each bill. The last one
// is skipped, and set to the second, if nodes is 0. grid receives the kWh
// exchanged with the grid under the default rule, and charge its battery, with
// one more value.
// Returns 1 on success and 0 if the input is not valid.
int compare_home(const double* prices, const double* energy, const int* bill, int count,
                 double capacity, double power, double efficiency, int nodes, double* cost,
                 double* grid, double* charge) {
    try {
        const Battery battery{capacity, power, efficiency};
        const std::vector<int> bills(bill, bill + count);
        std::vector<HomePeriod> periods;
        for (int t = 0; t < count; ++t)
            periods.push_back({prices[t], prices[count + t], energy[t], energy[count + t], 1,
                               prices[2 * count + t]});

        const HomeRun rule = run_self_consumption(battery, periods);
        cost[0] = capped_cost(periods, run_without_battery(periods), bills);
        cost[1] = capped_cost(periods, rule, bills);
        cost[2] = cost[1];
        if (nodes > 0)
            cost[2] = std::min(cost[1], capped_cost(periods, plan_home(battery, periods, 0, nodes),
                                                    bills));
        std::copy(rule.grid.begin(), rule.grid.end(), grid);
        std::copy(rule.charge.begin(), rule.charge.end(), charge);
        return 1;
    } catch (const std::exception&) {
        return 0;
    }
}

}
