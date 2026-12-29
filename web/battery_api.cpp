// C interface between the engine and JavaScript. The page writes the prices
// into arrays allocated with malloc and reads the results from others.

#include <exception>
#include <vector>

#include "strategy.hpp"

namespace {

void write_run(const Battery& battery, const std::vector<double>& charge, double* charge_out,
               double* energy_out) {
    for (std::size_t t = 0; t < charge.size(); ++t) {
        charge_out[t] = charge[t];
        if (t + 1 < charge.size()) energy_out[t] = grid_energy(battery, charge[t], charge[t + 1]);
    }
}

}  // namespace

extern "C" {

// Plans all periods. day_length has the number of periods of each day.
// If known is 0, each day is planned without its prices.
// charge_out needs one more value than there are periods. In energy_out,
// positive means bought and negative means sold.
// Returns 1 on success and 0 if the input is not valid.
int plan_battery(const double* price, const double* hours, const int* day_length, int days,
                 double power, double capacity, double efficiency, int known, int nodes,
                 double* charge_out, double* energy_out) {
    try {
        const Battery battery{capacity, power, efficiency};
        std::vector<MarketPeriod> all;
        std::vector<Day> by_day(days);
        for (int d = 0, t = 0; d < days; ++d)
            for (int i = 0; i < day_length[d]; ++i, ++t) {
                by_day[d].push_back({price[t], hours[t]});
                all.push_back(by_day[d].back());
            }
        const std::vector<double> charge =
            known ? optimize(BatteryModel(battery, all), 0, nodes).state
                  : run_day_ahead(battery, by_day, average_of_last_days(7), nodes).charge;
        write_run(battery, charge, charge_out, energy_out);
        return 1;
    } catch (const std::exception&) {
        return 0;
    }
}
}
