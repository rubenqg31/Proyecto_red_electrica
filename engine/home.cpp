#include "home.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>

#include "optimizer.hpp"

namespace {

void validate_periods(const std::vector<HomePeriod>& periods) {
    for (const HomePeriod& p : periods)
        if (!std::isfinite(p.buy_price) || !std::isfinite(p.sell_price) || !(p.load >= 0) ||
            !std::isfinite(p.load) || !(p.solar >= 0) || !std::isfinite(p.solar) ||
            !(p.hours > 0) || !std::isfinite(p.hours) || !std::isfinite(p.toll))
            throw std::invalid_argument("invalid home period");
}

// The charge that would leave the home exchanging nothing with the grid. It may
// be out of reach.
double balanced_charge(const Battery& battery, const HomePeriod& p, double charge) {
    const double surplus = p.solar - p.load;
    return charge + (surplus > 0 ? surplus * battery.efficiency : surplus);
}

// Fills in grid and cost from the charge.
void settle_run(const Battery& battery, const std::vector<HomePeriod>& periods, HomeRun& run) {
    for (std::size_t t = 0; t < periods.size(); ++t) {
        const HomePeriod& p = periods[t];
        run.grid.push_back(p.load - p.solar +
                           grid_energy(battery, run.charge[t], run.charge[t + 1]));
        run.cost -= settle(p, run.grid.back());
    }
}

class HomeModel : public StorageModel {
public:
    HomeModel(const Battery& battery, const std::vector<HomePeriod>& periods)
        : battery_(battery), periods_(periods) {}

    int periods() const override { return static_cast<int>(periods_.size()); }

    std::vector<double> grid(int nodes) const override {
        return uniform_grid(0, battery_.capacity, nodes);
    }

    Range reach(int t, double s) const override {
        return reachable_charge(battery_, s, periods_[t].hours);
    }

    double reward(int t, double s, double next) const override {
        const HomePeriod& p = periods_[t];
        return settle(p, p.load - p.solar + grid_energy(battery_, s, next));
    }

    void kinks(int t, double s, std::vector<double>& out) const override {
        out.push_back(s);
        out.push_back(balanced_charge(battery_, periods_[t], s));
    }

private:
    const Battery& battery_;
    const std::vector<HomePeriod>& periods_;
};

}  // namespace

double settle(const HomePeriod& p, double grid) {
    return -grid * (grid > 0 ? p.buy_price : p.sell_price);
}

HomeRun run_without_battery(const std::vector<HomePeriod>& periods) {
    validate_periods(periods);
    HomeRun run;
    run.charge.assign(periods.size() + 1, 0.0);
    for (const HomePeriod& p : periods) {
        run.grid.push_back(p.load - p.solar);
        run.cost -= settle(p, run.grid.back());
    }
    return run;
}

HomeRun run_self_consumption(const Battery& battery, const std::vector<HomePeriod>& periods,
                             double initial_charge) {
    validate(battery);
    validate_periods(periods);
    if (!(initial_charge >= 0 && initial_charge <= battery.capacity))
        throw std::invalid_argument("initial charge out of range");
    HomeRun run;
    run.charge.push_back(initial_charge);
    for (const HomePeriod& p : periods) {
        const double s = run.charge.back();
        const StorageModel::Range reach = reachable_charge(battery, s, p.hours);
        run.charge.push_back(std::clamp(balanced_charge(battery, p, s), reach.lo, reach.hi));
    }
    settle_run(battery, periods, run);
    return run;
}

HomeRun plan_home(const Battery& battery, const std::vector<HomePeriod>& periods,
                  double initial_charge, int nodes) {
    validate(battery);
    validate_periods(periods);
    HomeRun run;
    run.charge = optimize(HomeModel(battery, periods), initial_charge, nodes).state;
    settle_run(battery, periods, run);
    return run;
}

double capped_cost(const std::vector<HomePeriod>& periods, const HomeRun& run,
                   const std::vector<int>& bill) {
    if (run.grid.size() != periods.size() || bill.size() != periods.size())
        throw std::invalid_argument("periods, run and bill must have the same length");
    std::vector<double> energy;  // of each bill, imports minus exports
    double total = 0;
    for (std::size_t t = 0; t < periods.size(); ++t) {
        if (bill[t] < 0) throw std::invalid_argument("bill numbers must not be negative");
        if (static_cast<std::size_t>(bill[t]) >= energy.size()) energy.resize(bill[t] + 1, 0.0);
        const double tolls = std::max(0.0, run.grid[t]) * periods[t].toll;
        total += tolls;
        energy[bill[t]] -= settle(periods[t], run.grid[t]) + tolls;
    }
    for (double e : energy) total += std::max(0.0, e);
    return total;
}
