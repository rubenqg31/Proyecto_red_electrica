#include "battery.hpp"

#include <algorithm>
#include <cmath>
#include <stdexcept>
#include <utility>

namespace {
// Absorbs rounding, such as 0.85 * (1 / 0.85) not being exactly 1.
constexpr double tolerance = 1e-9;
}  // namespace

void validate(const Battery& b) {
    // Written as !(x > 0) so that NaN is rejected too.
    if (!(b.capacity > 0) || !std::isfinite(b.capacity))
        throw std::invalid_argument("capacity must be positive and finite");
    if (!(b.power > 0)) throw std::invalid_argument("power must be positive");
    if (!(b.efficiency > 0 && b.efficiency <= 1))
        throw std::invalid_argument("efficiency must be in (0, 1]");
}

BatteryStep step(const Battery& b, double charge, Action action, double energy,
                 const MarketPeriod& period) {
    const BatteryStep rejected{charge, 0, false};
    if (action == Action::idle) return {charge, 0, true};
    if (!(energy >= 0) || energy > b.power * period.hours + tolerance) return rejected;

    const bool buying = action == Action::buy;
    const double next = buying ? charge + energy * b.efficiency : charge - energy;
    if (next < -tolerance || next > b.capacity + tolerance) return rejected;
    return {std::clamp(next, 0.0, b.capacity), (buying ? -energy : energy) * period.price, true};
}

double grid_energy(const Battery& b, double charge, double next) {
    const double change = next - charge;
    return change > 0 ? change / b.efficiency : change;
}

StorageModel::Range reachable_charge(const Battery& b, double charge, double hours) {
    const double limit = b.power * hours;
    return {std::max(0.0, charge - limit),
            std::min(b.capacity, charge + limit * b.efficiency)};
}

std::vector<double> uniform_grid(double lo, double hi, int nodes) {
    std::vector<double> grid(nodes);
    for (int i = 0; i < nodes; ++i) grid[i] = lo + (hi - lo) * i / (nodes - 1);
    grid.back() = hi;
    return grid;
}

BatteryModel::BatteryModel(Battery battery, std::vector<MarketPeriod> periods)
    : battery_(battery), periods_(std::move(periods)) {
    validate(battery_);
    for (const MarketPeriod& p : periods_)
        if (!std::isfinite(p.price) || !(p.hours > 0) || !std::isfinite(p.hours))
            throw std::invalid_argument("invalid market period");
}

int BatteryModel::periods() const { return static_cast<int>(periods_.size()); }

std::vector<double> BatteryModel::grid(int nodes) const {
    return uniform_grid(0, battery_.capacity, nodes);
}

StorageModel::Range BatteryModel::reach(int t, double s) const {
    return reachable_charge(battery_, s, periods_[t].hours);
}

double BatteryModel::reward(int t, double s, double next) const {
    return -grid_energy(battery_, s, next) * periods_[t].price;
}

void BatteryModel::kinks(int, double s, std::vector<double>& out) const {
    out.push_back(s);  // idle: buying and selling have different slopes
}
