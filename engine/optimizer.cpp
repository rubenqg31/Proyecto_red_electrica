#include "optimizer.hpp"

#include <algorithm>
#include <cmath>
#include <limits>
#include <stdexcept>

void StorageModel::kinks(int, double, std::vector<double>&) const {}
double StorageModel::terminal(double) const { return 0; }

namespace {

class Interpolator {
public:
    explicit Interpolator(const std::vector<double>& grid) : grid_(grid) {}

    double operator()(const double* values, double s) const {
        const auto above = std::upper_bound(grid_.begin(), grid_.end(), s);
        if (above == grid_.begin()) return values[0];
        if (above == grid_.end()) return values[grid_.size() - 1];
        const std::size_t i = above - grid_.begin();
        const double w = (s - grid_[i - 1]) / (grid_[i] - grid_[i - 1]);
        return (1 - w) * values[i - 1] + w * values[i];
    }

private:
    const std::vector<double>& grid_;
};

struct Choice {
    double next;
    double value;
};

// Best end state for period t, given the tabulated value of the next period.
Choice best_choice(const StorageModel& model, const std::vector<double>& grid,
                   const Interpolator& interpolate, const double* next_values,
                   int t, double s, std::vector<double>& candidates) {
    const auto [lo, hi] = model.reach(t, s);
    Choice best{lo, -std::numeric_limits<double>::infinity()};

    const auto consider = [&](double next, double future) {
        const double value = model.reward(t, s, next) + future;
        // The margin keeps rounding noise from beating an earlier candidate.
        if (value > best.value + 1e-12 * (1 + std::abs(value))) best = {next, value};
    };

    candidates.clear();
    model.kinks(t, s, candidates);
    for (double next : candidates)
        if (next >= lo && next <= hi) consider(next, interpolate(next_values, next));
    consider(lo, interpolate(next_values, lo));
    consider(hi, interpolate(next_values, hi));

    std::size_t i = std::lower_bound(grid.begin(), grid.end(), lo) - grid.begin();
    for (; i < grid.size() && grid[i] <= hi; ++i) consider(grid[i], next_values[i]);
    return best;
}

}  // namespace

Plan optimize(const StorageModel& model, double initial_state, int nodes) {
    if (nodes < 2) throw std::invalid_argument("the grid needs at least two nodes");
    const std::vector<double> grid = model.grid(nodes);
    if (!(initial_state >= grid.front() && initial_state <= grid.back()))
        throw std::invalid_argument("the initial state is outside the grid");

    const int periods = model.periods();
    const std::size_t width = grid.size();
    const Interpolator interpolate(grid);
    std::vector<double> candidates;

    // values[t * width + i] is V[t](grid[i]).
    std::vector<double> values((periods + 1) * width);
    for (std::size_t i = 0; i < width; ++i)
        values[periods * width + i] = model.terminal(grid[i]);
    for (int t = periods - 1; t >= 0; --t) {
        const double* next_values = &values[(t + 1) * width];
        for (std::size_t i = 0; i < width; ++i)
            values[t * width + i] = best_choice(model, grid, interpolate, next_values,
                                                t, grid[i], candidates).value;
    }

    // Walk forward from the real initial state, which need not be a node.
    Plan plan;
    plan.table_value = interpolate(values.data(), initial_state);
    plan.state.reserve(periods + 1);
    plan.state.push_back(initial_state);
    for (int t = 0; t < periods; ++t) {
        const double s = plan.state.back();
        const double next = best_choice(model, grid, interpolate,
                                        &values[(t + 1) * width], t, s, candidates).next;
        plan.value += model.reward(t, s, next);
        plan.state.push_back(next);
    }
    plan.value += model.terminal(plan.state.back());
    return plan;
}
