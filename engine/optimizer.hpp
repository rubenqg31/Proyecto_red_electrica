#pragma once

#include <vector>

#include "storage_model.hpp"

struct Plan {
    std::vector<double> state;  // periods() + 1 values; state[0] is the start
    double value = 0;           // money of the plan, replayed with the model
    double table_value = 0;     // same quantity as estimated by the table
};

// Backward dynamic programming with every price known in advance.
//
//   V[T](s) = terminal(s)
//   V[t](s) = max over next in reach(t, s) of reward(t, s, next) + V[t+1](next)
//
// V is tabulated on the model's grid and linearly interpolated in between.
// Both terms are then piecewise linear in next, so the maximum is at a grid
// node, a kink of the reward or an end of the range, and checking those points
// is enough. The only approximation is the interpolation of V: the plan is
// always feasible, and it approaches the optimum as nodes grows. A large gap
// between value and table_value means that the grid is too coarse.
Plan optimize(const StorageModel& model, double initial_state, int nodes = 201);
