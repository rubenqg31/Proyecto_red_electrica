// C interface between the water heater and JavaScript.

#include <algorithm>
#include <exception>
#include <iterator>
#include <utility>
#include <vector>

#include "water_heater.hpp"

namespace {

constexpr double ambient = 20;
constexpr double cold_water = 15;
constexpr double use_temp = 38;     // of the mixed water of a shower
constexpr double min_after = 40;    // the tank must still be this hot after a draw
constexpr double daily_temp = 60;   // reached at least once a day, against legionella
constexpr double max_temp = 75;

}  // namespace

extern "C" {

// Compares several ways to run a heater with hourly prices (EUR/kWh).
//
// clock has the clock hour of each period. showers has 24 values: litres of
// mixed water used at the start of each clock hour. daily_loss is the heat lost
// in a day at 65 C, in kWh. setpoint is the one of the plain thermostat.
//
// There are four runs, in this order: thermostat, best timer with one window,
// best timer with two, and the plan with all prices known. summary receives
// eight numbers for each: cost, cold periods, days below 60 C, setpoint, and
// start and length of each window. For the plan, the setpoint is replaced by
// the clock hour by which it gets to 60 C every day.
// temp receives the temperatures of the runs one after another, with one more
// value than periods in each.
// Returns 1 on success and 0 if the input is not valid.
int compare_heater(const double* price, const int* clock, int count, double litres, double power,
                   double daily_loss, const double* showers, double setpoint, double* summary,
                   double* temp) {
    try {
        const WaterHeater heater{litres, power, loss_coefficient(daily_loss, 65 - ambient),
                                 ambient, cold_water, max_temp};
        const std::vector<int> hours(clock, clock + count);
        std::vector<HeaterPeriod> periods;
        for (int t = 0; t < count; ++t) {
            HeaterPeriod period{price[t], 1};
            if (showers[clock[t]] > 0) {
                period.draw = shower_energy(showers[clock[t]], use_temp, cold_water);
                period.min_start_temp = min_after + period.draw / heat_capacity(heater);
            }
            periods.push_back(period);
        }

        const std::vector<double> setpoints{60, 65, 70, 75};
        TimerResult runs[4];
        runs[0].setpoint = setpoint;
        runs[0].run = run_thermostat(heater, periods, setpoint, setpoint);
        runs[0].days_below = days_below(runs[0].run, hours, daily_temp);
        runs[1] = best_timer(heater, periods, hours, 1, setpoints, daily_temp);
        runs[2] = best_timer(heater, periods, hours, 2, setpoints, daily_temp);

        // The plan must also get to 60 C every day. Fixing the hour by which it
        // does keeps the state one-dimensional: the plan does not have to
        // remember whether it has already been that hot. Every other hour is
        // tried, and then the neighbours of the best one.
        TimerResult& plan = runs[3];
        int best_hour = -1;
        const auto try_hour = [&](int hour) {
            std::vector<HeaterPeriod> hot = periods;
            for (int t = 1; t < count; ++t)
                if (clock[t] == hour)
                    hot[t].min_start_temp = std::max(hot[t].min_start_temp, daily_temp);
            HeaterRun run = plan_heater(heater, hot, setpoint, runs[2].run.temp.back(), 61);
            if (best_hour < 0 || std::pair(run.cold_periods, run.cost) <
                                     std::pair(plan.run.cold_periods, plan.run.cost)) {
                plan.run = std::move(run);
                best_hour = hour;
            }
        };
        for (int hour = 0; hour < 24; hour += 2) try_hour(hour);
        const int even = best_hour;
        try_hour((even + 23) % 24);
        try_hour((even + 1) % 24);
        plan.setpoint = best_hour;
        plan.days_below = days_below(plan.run, hours, daily_temp);

        for (const TimerResult& r : runs) {
            double values[8] = {r.run.cost, double(r.run.cold_periods), double(r.days_below),
                                r.setpoint};
            for (std::size_t w = 0; w < r.windows.size(); ++w) {
                values[4 + 2 * w] = r.windows[w].start;
                values[5 + 2 * w] = r.windows[w].length;
            }
            summary = std::copy(std::begin(values), std::end(values), summary);
            temp = std::copy(r.run.temp.begin(), r.run.temp.end(), temp);
        }
        return 1;
    } catch (const std::exception&) {
        return 0;
    }
}
}
