// Every expected number here was worked out by hand or by an independent
// method, never copied from the output of the engine.

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <functional>
#include <limits>
#include <random>
#include <stdexcept>
#include <vector>

#include "battery.hpp"
#include "home.hpp"
#include "optimizer.hpp"
#include "strategy.hpp"
#include "water_heater.hpp"

namespace {

int checks = 0;
int failures = 0;

void check(bool ok, const char* what) {
    ++checks;
    if (!ok) {
        ++failures;
        std::printf("FAIL  %s\n", what);
    }
}

void near(double actual, double expected, double margin, const char* what) {
    check(std::abs(actual - expected) <= margin, what);
    if (!(std::abs(actual - expected) <= margin))
        std::printf("      got %.6f, expected %.6f\n", actual, expected);
}

void throws(const std::function<void()>& f, const char* what) {
    try {
        f();
    } catch (const std::invalid_argument&) {
        check(true, what);
        return;
    }
    check(false, what);
}

const Battery unlimited{1, INFINITY, 0.85};

std::vector<MarketPeriod> hourly(const std::vector<double>& prices) {
    std::vector<MarketPeriod> periods;
    for (double p : prices) periods.push_back({p, 1});
    return periods;
}

double profit(const Battery& b, const std::vector<double>& prices, int nodes = 201) {
    return optimize(BatteryModel(b, hourly(prices)), 0, nodes).value;
}

void battery_steps() {
    const BatteryStep full = step(unlimited, 0, Action::buy, 1 / 0.85, {10, 1});
    check(full.feasible, "fill from empty is accepted");
    near(full.charge, 1, 1e-9, "fill from empty: charge");
    near(full.money, -11.7647, 1e-4, "fill from empty: money");

    const BatteryStep empty = step(unlimited, 1, Action::sell, 1, {60, 1});
    near(empty.charge, 0, 1e-9, "sell everything: charge");
    near(empty.money, 60, 1e-9, "sell everything: money");

    const BatteryStep refused = step(unlimited, 0, Action::sell, 0.1, {60, 1});
    check(!refused.feasible && refused.charge == 0 && refused.money == 0,
          "selling while empty is rejected and changes nothing");
    check(!step(unlimited, 1, Action::buy, 0.1, {60, 1}).feasible, "overcharging is rejected");
    check(!step(unlimited, 0, Action::buy, -1, {60, 1}).feasible, "negative energy is rejected");
    check(!step(unlimited, 0, Action::buy, NAN, {60, 1}).feasible, "NaN energy is rejected");

    const Battery limited{4, 1, 0.85};
    check(step(limited, 0, Action::buy, 0.25, {10, 0.25}).feasible, "P * dt is allowed");
    check(!step(limited, 0, Action::buy, 1, {10, 0.25}).feasible,
          "with 15 min periods the limit is P * dt, not P");

    throws([] { validate(Battery{0, 1, 0.85}); }, "zero capacity is rejected");
    throws([] { validate(Battery{1, 1, 1.1}); }, "efficiency above 1 is rejected");
    throws([] { validate(Battery{NAN, 1, 0.85}); }, "NaN capacity is rejected");
}

void known_battery_plans() {
    near(profit(unlimited, {10, 60, 40, 120, 30}), 121.1765, 1e-4, "10 60 40 120 30");
    near(profit(unlimited, {50, 50, 50, 50}), 0, 1e-9, "constant price earns nothing");
    near(profit(unlimited, {}), 0, 0, "no periods");
    for (double p1 : {-20.0, 0.0, 10.0, 50.0, 51.0, 80.0})
        for (double p2 : {0.0, 30.0, 60.0})
            near(profit(unlimited, {p1, p2}), std::max(0.0, p2 - p1 / 0.85), 1e-9,
                 "two prices: S * (p2 - p1 / eta) or nothing");
    // 1 MW and 4 MWh: only 0.85 MWh fit in one hour of charging.
    near(profit({4, 1, 0.85}, {10, 100}), 0.85 * 100 - 10, 1e-9, "power limit when charging");
    near(optimize(BatteryModel({4, 1, 0.85}, {{10, 0.25}, {100, 0.25}}), 0).value,
         (0.85 * 100 - 10) / 4, 1e-9, "power limit with 15 min periods");
    // Two paid charges with a free discharge in between.
    near(profit(unlimited, {-10, 0, -10}), 20 / 0.85, 1e-9, "negative prices");
}

// Every sequence of charges on a coarse grid, with no dynamic programming.
double brute_force(const Battery& b, const std::vector<MarketPeriod>& periods, std::size_t t,
                   double charge, int levels) {
    if (t == periods.size()) return 0;
    double best = -std::numeric_limits<double>::infinity();
    for (int i = 0; i < levels; ++i) {
        const double next = b.capacity * i / (levels - 1);
        const double energy = grid_energy(b, charge, next);
        const Action action = energy > 0 ? Action::buy : energy < 0 ? Action::sell : Action::idle;
        const BatteryStep s = step(b, charge, action, std::abs(energy), periods[t]);
        if (s.feasible)
            best = std::max(best, s.money + brute_force(b, periods, t + 1, s.charge, levels));
    }
    return best;
}

void random_battery_plans() {
    std::mt19937 random(7);
    std::uniform_real_distribution<double> price(-30, 150);
    double worst = 0;
    bool valid = true, money_matches = true;
    for (int trial = 0; trial < 60; ++trial) {
        std::vector<MarketPeriod> periods(6);
        for (MarketPeriod& p : periods) p = {price(random), 1};

        // Without a power limit, buying or selling everything is optimal, so
        // five levels are already exact.
        const double exact = brute_force(unlimited, periods, 0, 0, 5);
        worst = std::max(worst, std::abs(exact - optimize(BatteryModel(unlimited, periods), 0).value));

        // With a limit, replay the plan using step(), which knows the rules.
        const Battery limited{2, 0.7, 0.85};
        const Plan plan = optimize(BatteryModel(limited, periods), 0);
        double money = 0;
        for (std::size_t t = 0; t < periods.size(); ++t) {
            const double energy = grid_energy(limited, plan.state[t], plan.state[t + 1]);
            const Action action =
                energy > 0 ? Action::buy : energy < 0 ? Action::sell : Action::idle;
            const BatteryStep s = step(limited, plan.state[t], action, std::abs(energy), periods[t]);
            valid = valid && s.feasible;
            money += s.money;
        }
        money_matches = money_matches && std::abs(money - plan.value) < 1e-9;
        if (plan.value < brute_force(limited, periods, 0, 0, 11) - 0.05) valid = false;
    }
    near(worst, 0, 1e-9, "random prices: same as brute force");
    check(valid, "limited plans are feasible and not worse than brute force");
    check(money_matches, "replaying a plan gives the same money");
}

const WaterHeater tank{80, 1.5, loss_coefficient(1.38, 45), 20, 15, 75};

void heater_physics() {
    near(heat_capacity(tank) * 45, 4.19, 0.005, "80 L from 15 to 60 C");
    HeaterPeriod night{0.1, 8};
    near(unheated_temp(tank, night, 65), 60.3, 0.05, "80 L at 65 C after 8 h off");
    double temp = 65;
    for (int i = 0; i < 32; ++i) temp = unheated_temp(tank, {0.1, 0.25}, temp);
    near(temp, unheated_temp(tank, night, 65), 1e-9, "cooling does not depend on the period length");
    near(unheated_temp(tank, {0.1, 1, 100}, 60), 15.07, 0.01, "a huge draw stops at cold water");
}

void heater_plans() {
    // 1 kWh per degree, ambient at 0 and 90 % kept from one period to the next.
    const WaterHeater simple{1 / 0.001163, 100, -std::log(0.9), 0, 0, 10};
    near(plan_heater(simple, {{10, 1}, {20, 1}}, 0, 2).cost, 22.222, 0.05, "heat early: 22.2");
    near(plan_heater(simple, {{10, 1}, {10.5, 1}}, 0, 2).cost, 21, 1e-6, "wait: 21");

    // A week with two showers a day and a clear cheap valley.
    std::vector<HeaterPeriod> week;
    std::vector<int> clock;
    const double shower = shower_energy(40, 38, 15);
    for (int t = 0; t < 7 * 24; ++t) {
        const int hour = t % 24;
        HeaterPeriod p{hour < 8 ? 0.08 : hour < 18 ? 0.14 : 0.22, 1};
        if (hour == 8 || hour == 21) {
            p.draw = shower;
            p.min_start_temp = 40 + shower / heat_capacity(tank);
        }
        week.push_back(p);
        clock.push_back(hour);
    }
    const HeaterRun best = plan_heater(tank, week, 65, 65);
    const HeaterRun thermostat = run_thermostat(tank, week, 65, 65);
    const TimerResult timer = best_timer(tank, week, clock, 1, {65}, 60);
    check(timer.days_below == 0, "the best timer gets to 60 C every day");
    check(best.cold_periods == 0 && thermostat.cold_periods == 0 && timer.run.cold_periods == 0,
          "nobody has a cold shower");
    check(best.cost < timer.run.cost && timer.run.cost < thermostat.cost,
          "plan < timer < thermostat");

    // Energy bought = energy used + energy lost + change in the tank.
    double bought = 0, lost = 0, used = 0;
    bool within_limits = true;
    for (std::size_t t = 0; t < week.size(); ++t) {
        const double after_draw = best.temp[t] - week[t].draw / heat_capacity(tank);
        bought += best.energy[t];
        used += week[t].draw;
        lost += heat_capacity(tank) * (after_draw - unheated_temp(tank, week[t], best.temp[t]));
        within_limits = within_limits && best.energy[t] >= -1e-9 &&
                        best.energy[t] <= 1.5 + 1e-9 && best.temp[t + 1] <= 75 + 1e-9;
    }
    near(bought, used + lost + heat_capacity(tank) * (best.temp.back() - 65), 1e-6,
         "energy is conserved");
    check(within_limits, "power and temperature limits hold");

    // An impossible request is reported, not hidden.
    std::vector<HeaterPeriod> rushed{{0.1, 1}, {0.1, 1, shower, 60}};
    check(plan_heater(tank, rushed, 15, 15).cold_periods == 1, "impossible comfort is reported");

    const std::vector<bool> mask = timer_mask(clock, {{22, 4}});
    check(mask[22] && mask[23] && mask[0] && mask[1] && !mask[2] && !mask[21],
          "a timer can cross midnight");

    // More freedom can never cost more, except for the heat left at the end.
    const auto net = [](const HeaterRun& run) {
        return run.cost - 0.22 * heat_capacity(tank) * (run.temp.back() - 65);
    };
    const TimerResult hotter = best_timer(tank, week, clock, 1, {65, 70, 75}, 60);
    check(hotter.run.cost <= timer.run.cost, "choosing the setpoint does not cost more");
    const TimerResult two = best_timer(tank, week, clock, 2, {65}, 60);
    const std::vector<bool> both = timer_mask(clock, two.windows);
    bool only_when_on = true;
    for (std::size_t t = 0; t < week.size(); ++t)
        only_when_on = only_when_on && (both[t] || std::abs(two.run.energy[t]) < 1e-9);
    check(two.windows.size() == 2 && only_when_on && two.run.cold_periods == 0,
          "with two windows it only heats inside them");
    check(best.cost <= net(two.run) + 0.01, "the plan is not worse than two windows");

    // Three days, the second one of 23 h. Only the last one never gets to 60.
    std::vector<int> days;
    for (int d = 0; d < 3; ++d)
        for (int h = 0; h < 24; ++h)
            if (d != 1 || h != 2) days.push_back(h);
    HeaterRun warm;
    warm.temp.assign(days.size() + 1, 50.0);
    warm.temp[24] = 60;  // end of the last hour of the first day
    warm.temp[25] = 61;  // end of the first hour of the second day
    check(days_below(warm, days, 60) == 1 && days_below(warm, days, 61) == 2 &&
              days_below(warm, days, 62) == 3 && days_below(warm, days, 50) == 0,
          "days that never get to a temperature");
}

void homes() {
    const Battery small{5, 5, 0.85};
    const std::vector<HomePeriod> day{{0.18, 0.05, 0, 1, 1}, {0.18, 0.05, 1, 0, 1}};
    const auto saving = [&](const Battery& b) {
        return run_without_battery(day).cost - plan_home(b, day).cost;
    };
    near(run_without_battery(day).cost, 0.13, 1e-9, "without a battery");
    near(saving(small), 0.103, 1e-9, "storing 1 kWh of surplus saves 10.3 cents");
    near(saving({5, 5, 0.2}), 0, 1e-9, "a very poor battery is not used");

    // A surplus that does not fall on a grid node must still be stored whole.
    const std::vector<HomePeriod> odd{{0.18, 0.05, 0, 0.703, 1}, {0.18, 0.05, 1, 0, 1}};
    near(run_without_battery(odd).cost - plan_home(small, odd).cost,
         0.703 * (0.85 * 0.18 - 0.05), 1e-9, "exactly the surplus is stored");

    std::vector<HomePeriod> market;
    for (double p : {10.0, 60.0, 40.0, 120.0, 30.0}) market.push_back({p, p, 0, 0, 1});
    near(-plan_home(unlimited, market).cost, 121.1765, 1e-4, "an empty home is just a battery");

    // The default rule, by hand. 3 kWh of surplus, then 1 and 4 kWh needed.
    const std::vector<HomePeriod> sunny{
        {0.18, 0.05, 1, 4, 1}, {0.10, 0.05, 1, 0, 1}, {0.30, 0.05, 4, 0, 1}};
    const HomeRun rule = run_self_consumption(small, sunny);
    near(rule.charge[1], 2.55, 1e-9, "the rule stores the whole surplus");
    near(rule.grid[0], 0, 1e-9, "and exports nothing");
    near(rule.charge[2], 1.55, 1e-9, "it gives energy back at once, however cheap the grid is");
    near(rule.cost, (4 - 1.55) * 0.30, 1e-9, "and imports what is missing");
    const HomeRun weak = run_self_consumption({5, 2, 0.85}, sunny);
    near(weak.grid[0], -1, 1e-9, "surplus beyond the power is exported");
    near(weak.grid[2], 4 - 0.7, 1e-9, "the charge left covers part of the load");
    near(run_self_consumption({1, 5, 0.85}, sunny).grid[0], -(3 - 1 / 0.85), 1e-9,
         "surplus beyond the capacity is exported");
    check(plan_home(small, sunny).cost < rule.cost - 1e-6, "the plan waits for the dear hour");

    // Pseudo-random homes: the plan can never cost more than the rule.
    unsigned seed = 7;
    const auto draw = [&] { return (seed = seed * 1103515245u + 12345u) / 4294967296.0; };
    bool never_worse = true;
    for (int i = 0; i < 50; ++i) {
        std::vector<HomePeriod> home;
        for (int t = 0; t < 48; ++t) {
            const double buy = 0.05 + 0.3 * draw();
            home.push_back({buy, buy * draw(), draw(), 3 * draw() * (t % 24 > 8), 1});
        }
        never_worse &= plan_home({5, 2, 0.85}, home).cost <=
                       run_self_consumption({5, 2, 0.85}, home).cost + 1e-3;
    }
    check(never_worse, "the plan is never dearer than the rule");

    // Bill 0 exports 0.10 and imports nothing; bill 1 imports 0.36.
    const std::vector<HomePeriod> months{{0.18, 0.05, 0, 2, 1}, {0.18, 0.05, 2, 0, 1}};
    const HomeRun run = run_without_battery(months);
    near(capped_cost(months, run, {0, 0}), 0.26, 1e-9, "exports cancel imports in the same bill");
    near(capped_cost(months, run, {0, 1}), 0.36, 1e-9, "but not in another one");
    // 2 kWh exported for 0.40 against 2 kWh imported for 0.36, of which 0.10 are tolls.
    const std::vector<HomePeriod> tolls{{0.18, 0.20, 0, 2, 1, 0.05}, {0.18, 0.20, 2, 0, 1, 0.05}};
    near(capped_cost(tolls, run_without_battery(tolls), {0, 0}), 0.10, 1e-9,
         "exports never cancel the tolls");
}

void strategies() {
    const Battery battery{4, 1, 0.85};
    std::vector<Day> days(10);
    for (Day& day : days)
        for (int h = 0; h < 24; ++h) day.push_back({h < 6 ? 20.0 : h < 18 ? 50.0 : 90.0, 1});

    // If every day is the same, the forecast is perfect after the first day.
    // Per day: 4 MWh sold at 90, bought at 20 with eta = 0.85. The last charge
    // is kept for a day that never comes only if that is worth more.
    const StrategyRun run = run_day_ahead(battery, days, average_of_last_days(7));
    near(run.money, 9 * 4 * (90 - 20 / 0.85), 1e-6, "identical days");
    near(run.charge[24], 0, 0, "nothing is done without history");

    // Changing the last day must not change any decision, only the money.
    std::vector<Day> changed = days;
    for (MarketPeriod& p : changed.back()) p.price = 500 - 5 * p.price;
    const StrategyRun other = run_day_ahead(battery, changed, average_of_last_days(7));
    check(other.charge == run.charge && other.money != run.money,
          "decisions never depend on unknown prices");

    // Never better than knowing the prices, also when days change length.
    std::mt19937 random(3);
    std::uniform_real_distribution<double> noise(-40, 40);
    std::vector<Day> mixed;
    for (int d = 0; d < 12; ++d) {
        const int length = d == 4 ? 23 : d == 6 ? 25 : 24;
        const int split = d < 8 ? 1 : 4;
        Day day;
        for (int i = 0; i < length * split; ++i)
            day.push_back({60 + 40 * std::sin(i / split / 3.0) + noise(random), 1.0 / split});
        mixed.push_back(day);
    }
    std::vector<MarketPeriod> all;
    for (const Day& day : mixed) all.insert(all.end(), day.begin(), day.end());
    const double known = optimize(BatteryModel(battery, all), 0).value;
    const StrategyRun blind = run_day_ahead(battery, mixed, average_of_last_days(7));
    check(blind.money < known, "not knowing the prices costs money");
    check(blind.charge.size() == all.size() + 1, "one charge per period");
}

}  // namespace

int main() {
    battery_steps();
    known_battery_plans();
    random_battery_plans();
    heater_physics();
    heater_plans();
    homes();
    strategies();
    std::printf("%d checks, %d failures\n", checks, failures);
    return failures == 0 ? 0 : 1;
}
