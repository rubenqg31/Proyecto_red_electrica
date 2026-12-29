#include "water_heater.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <stdexcept>
#include <tuple>
#include <utility>

#include "battery.hpp"
#include "optimizer.hpp"

namespace {

constexpr double kwh_per_litre_degree = 0.001163;
constexpr double tolerance = 1e-6;

void validate_periods(const std::vector<HeaterPeriod>& periods) {
    for (const HeaterPeriod& p : periods)
        if (!std::isfinite(p.price) || !(p.hours > 0) || !std::isfinite(p.hours) ||
            !(p.draw >= 0) || !std::isfinite(p.draw) || !std::isfinite(p.min_start_temp))
            throw std::invalid_argument("invalid heater period");
}

class HeaterModel : public StorageModel {
public:
    HeaterModel(const WaterHeater& heater, const std::vector<HeaterPeriod>& periods,
                double final_min_temp)
        : heater_(heater), periods_(periods), final_min_temp_(final_min_temp),
          capacity_(heat_capacity(heater)) {
        // A missing degree must always cost more than heating it, even if the
        // heat is bought long before and partly lost.
        double highest_price = 0.01;
        for (const HeaterPeriod& p : periods_)
            highest_price = std::max(highest_price, std::abs(p.price));
        penalty_ = 10 * highest_price * capacity_;
        for (const HeaterPeriod& p : periods_) kept_.push_back(kept_share(heater_, p.hours));
    }

    int periods() const override { return static_cast<int>(periods_.size()); }

    std::vector<double> grid(int nodes) const override {
        const double lo = std::min(heater_.ambient, heater_.cold_water);
        std::vector<double> grid = uniform_grid(lo, heater_.max_temp, nodes);
        // The penalty bends at the required temperatures, so make them nodes.
        const auto add = [&](double temp) {
            if (temp > lo && temp < heater_.max_temp) grid.push_back(temp);
        };
        for (const HeaterPeriod& p : periods_) add(p.min_start_temp);
        add(final_min_temp_);
        std::sort(grid.begin(), grid.end());
        grid.erase(std::unique(grid.begin(), grid.end(),
                               [](double a, double b) { return b - a < 1e-9; }),
                   grid.end());
        return grid;
    }

    Range reach(int t, double s) const override {
        const double base = unheated_temp(heater_, periods_[t], s, kept_[t]);
        const double hottest = base + heater_.power * periods_[t].hours / capacity_;
        return {base, std::max(base, std::min(heater_.max_temp, hottest))};
    }

    double reward(int t, double s, double next) const override {
        const double base = unheated_temp(heater_, periods_[t], s, kept_[t]);
        return -periods_[t].price * capacity_ * (next - base) -
               penalty_ * std::max(0.0, periods_[t].min_start_temp - s);
    }

    double terminal(double s) const override {
        return -penalty_ * std::max(0.0, final_min_temp_ - s);
    }

private:
    const WaterHeater& heater_;
    const std::vector<HeaterPeriod>& periods_;
    double final_min_temp_;
    double capacity_;
    double penalty_;
    std::vector<double> kept_;  // kept_share of each period: exp() is slow
};

// Adds one period to a run, given the temperature at its end and the one it
// would have had without heating.
void append_period(HeaterRun& run, const WaterHeater& heater, const HeaterPeriod& period,
                   double base, double next) {
    const double start = run.temp.back();
    const double energy = heat_capacity(heater) * (next - base);
    if (start < period.min_start_temp - tolerance) ++run.cold_periods;
    run.energy.push_back(energy);
    run.cost += energy * period.price;
    run.temp.push_back(next);
}

// Runs a thermostat. It stops early, with an incomplete run, as soon as there
// are more than max_cold cold periods.
HeaterRun simulate(const WaterHeater& heater, const std::vector<HeaterPeriod>& periods,
                   double initial_temp, double setpoint, const std::vector<bool>& on,
                   int max_cold) {
    HeaterRun run;
    run.temp.reserve(periods.size() + 1);
    run.energy.reserve(periods.size());
    run.temp.push_back(initial_temp);
    double hours = 0, kept = 1;
    for (std::size_t t = 0; t < periods.size() && run.cold_periods <= max_cold; ++t) {
        if (periods[t].hours != hours) {
            hours = periods[t].hours;
            kept = kept_share(heater, hours);
        }
        const double base = unheated_temp(heater, periods[t], run.temp.back(), kept);
        double next = base;
        if (on.empty() || on[t]) {
            const double hottest = base + heater.power * periods[t].hours / heat_capacity(heater);
            next = std::max(base, std::min(setpoint, hottest));
        }
        append_period(run, heater, periods[t], base, next);
    }
    return run;
}

}  // namespace

void validate(const WaterHeater& h) {
    if (!(h.litres > 0) || !std::isfinite(h.litres))
        throw std::invalid_argument("litres must be positive and finite");
    if (!(h.power > 0)) throw std::invalid_argument("power must be positive");
    if (!(h.loss >= 0) || !std::isfinite(h.loss))
        throw std::invalid_argument("loss must not be negative");
    if (!std::isfinite(h.ambient) || !std::isfinite(h.cold_water) || !std::isfinite(h.max_temp) ||
        !(h.max_temp > std::max(h.ambient, h.cold_water)))
        throw std::invalid_argument("max_temp must be above ambient and cold water");
}

double heat_capacity(const WaterHeater& h) { return h.litres * kwh_per_litre_degree; }

double loss_coefficient(double kwh_per_day, double degrees) { return kwh_per_day / 24 / degrees; }

double shower_energy(double litres, double use_temp, double cold_water) {
    return litres * kwh_per_litre_degree * (use_temp - cold_water);
}

double kept_share(const WaterHeater& h, double hours) {
    return std::exp(-h.loss * hours / heat_capacity(h));
}

double unheated_temp(const WaterHeater& h, const HeaterPeriod& p, double temp) {
    return unheated_temp(h, p, temp, kept_share(h, p.hours));
}

double unheated_temp(const WaterHeater& h, const HeaterPeriod& p, double temp, double kept) {
    const double capacity = heat_capacity(h);
    // A draw cannot leave the tank colder than the water that replaces it.
    const double drawn = std::max(std::min(temp, h.cold_water), temp - p.draw / capacity);
    return h.ambient + (drawn - h.ambient) * kept;
}

HeaterRun plan_heater(const WaterHeater& heater, const std::vector<HeaterPeriod>& periods,
                      double initial_temp, double final_min_temp, int nodes) {
    validate(heater);
    validate_periods(periods);
    const Plan plan = optimize(HeaterModel(heater, periods, final_min_temp), initial_temp, nodes);
    HeaterRun run;
    run.temp.push_back(initial_temp);
    for (std::size_t t = 0; t < periods.size(); ++t)
        append_period(run, heater, periods[t],
                      unheated_temp(heater, periods[t], run.temp.back()), plan.state[t + 1]);
    if (run.temp.back() < final_min_temp - tolerance) ++run.cold_periods;
    return run;
}

HeaterRun run_thermostat(const WaterHeater& heater, const std::vector<HeaterPeriod>& periods,
                         double initial_temp, double setpoint, const std::vector<bool>& on) {
    validate(heater);
    validate_periods(periods);
    if (!(setpoint <= heater.max_temp))
        throw std::invalid_argument("setpoint must not exceed max_temp");
    if (!on.empty() && on.size() != periods.size())
        throw std::invalid_argument("the mask needs one value per period");
    return simulate(heater, periods, initial_temp, setpoint, on, std::numeric_limits<int>::max());
}

std::vector<bool> timer_mask(const std::vector<int>& clock, const std::vector<Timer>& windows) {
    bool on_at[24] = {};
    for (const Timer& w : windows)
        for (int i = 0; i < w.length; ++i) on_at[(w.start + i) % 24] = true;
    std::vector<bool> on;
    on.reserve(clock.size());
    for (int hour : clock) on.push_back(on_at[hour]);
    return on;
}

int days_below(const HeaterRun& run, const std::vector<int>& clock, double temp) {
    if (run.temp.size() != clock.size() + 1)
        throw std::invalid_argument("the run and the clock must have the same length");
    int days = 0;
    double highest = temp;  // so that nothing is counted before the first day
    for (std::size_t t = 0; t < clock.size(); ++t) {
        if (t == 0 || clock[t] < clock[t - 1]) {
            if (highest < temp - tolerance) ++days;
            highest = run.temp[t + 1];
        }
        highest = std::max(highest, run.temp[t + 1]);
    }
    return highest < temp - tolerance ? days + 1 : days;
}

TimerResult best_timer(const WaterHeater& heater, const std::vector<HeaterPeriod>& periods,
                       const std::vector<int>& clock, int windows,
                       const std::vector<double>& setpoints, double daily_temp) {
    if (clock.size() != periods.size())
        throw std::invalid_argument("the clock needs one value per period");
    if (setpoints.empty() || windows < 1 || windows > 2)
        throw std::invalid_argument("a timer needs setpoints and one or two windows");
    validate(heater);
    validate_periods(periods);
    for (double setpoint : setpoints)
        if (!(setpoint <= heater.max_temp))
            throw std::invalid_argument("setpoint must not exceed max_temp");
    for (int hour : clock)
        if (hour < 0 || hour > 23) throw std::invalid_argument("clock hours go from 0 to 23");

    std::vector<std::vector<Timer>> options;
    if (windows == 1) {
        for (int length = 1; length < 24; ++length)
            for (int start = 0; start < 24; ++start) options.push_back({{start, length}});
        options.push_back({{0, 24}});
    } else {
        for (int start = 0; start < 24; ++start)
            for (int length = 1; length <= 4; ++length)
                for (int second = start + length + 1; second < 24; ++second)
                    for (int other = 1; other <= 4 && second + other < start + 24; ++other)
                        options.push_back({{start, length}, {second, other}});
    }

    TimerResult best;
    bool found = false;
    for (double setpoint : setpoints) {
        for (const std::vector<Timer>& option : options) {
            const int max_cold =
                found ? best.run.cold_periods : std::numeric_limits<int>::max();
            HeaterRun run = simulate(heater, periods, setpoint, setpoint,
                                     timer_mask(clock, option), max_cold);
            if (run.cold_periods > max_cold) continue;
            const int below = days_below(run, clock, daily_temp);
            if (!found || std::tuple(run.cold_periods, below, run.cost) <
                              std::tuple(best.run.cold_periods, best.days_below, best.run.cost)) {
                best = {option, setpoint, below, std::move(run)};
                found = true;
            }
        }
    }
    return best;
}
