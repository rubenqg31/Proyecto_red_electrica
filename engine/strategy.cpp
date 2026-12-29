#include "strategy.hpp"

#include <algorithm>
#include <stdexcept>

#include "optimizer.hpp"

namespace {

// Mean price of a day between two clock times. If the day is too short (the
// clock change in March), its last price is used.
double mean_price(const Day& day, double from, double to) {
    double clock = 0, weighted = 0, covered = 0;
    for (const MarketPeriod& p : day) {
        const double overlap = std::min(to, clock + p.hours) - std::max(from, clock);
        if (overlap > 0) {
            weighted += overlap * p.price;
            covered += overlap;
        }
        clock += p.hours;
    }
    return covered > 0 ? weighted / covered : day.back().price;
}

}  // namespace

Forecast average_of_last_days(int days) {
    if (days < 1) throw std::invalid_argument("at least one day is needed");
    return [days](const std::vector<Day>& past, const std::vector<double>& hours) {
        const std::size_t used = std::min<std::size_t>(days, past.size());
        std::vector<double> prices;
        double clock = 0;
        for (double length : hours) {
            double sum = 0;
            for (std::size_t i = past.size() - used; i < past.size(); ++i)
                sum += mean_price(past[i], clock, clock + length);
            prices.push_back(sum / used);
            clock += length;
        }
        return prices;
    };
}

StrategyRun run_day_ahead(const Battery& battery, const std::vector<Day>& days,
                          const Forecast& forecast, int nodes) {
    validate(battery);
    StrategyRun run;
    run.charge.push_back(0);
    std::vector<Day> past;
    for (const Day& day : days) {
        if (day.empty()) throw std::invalid_argument("a day has no periods");
        std::vector<double> plan(day.size() + 1, run.charge.back());
        if (!past.empty()) {
            // The calendar is known in advance; the prices are not.
            std::vector<double> hours;
            for (const MarketPeriod& p : day) hours.push_back(p.hours);
            const std::vector<double> prices = forecast(past, hours);
            if (prices.size() != day.size())
                throw std::runtime_error("the forecast has the wrong length");
            std::vector<MarketPeriod> expected;
            for (int repeat = 0; repeat < 2; ++repeat)
                for (std::size_t t = 0; t < day.size(); ++t)
                    expected.push_back({prices[t], hours[t]});
            plan = optimize(BatteryModel(battery, expected), run.charge.back(), nodes).state;
        }
        for (std::size_t t = 0; t < day.size(); ++t) {
            run.money -= grid_energy(battery, plan[t], plan[t + 1]) * day[t].price;
            run.charge.push_back(plan[t + 1]);
        }
        past.push_back(day);
    }
    return run;
}
