#pragma once

#include <vector>

// What the optimizer needs to know about "something that stores energy".
//
// The decision in each period is expressed as the state at the end of that
// period (state of charge, water temperature...). The optimizer never learns
// what the state means, so the same code plans a battery, a tank or a home.
class StorageModel {
public:
    struct Range {
        double lo;
        double hi;
    };

    virtual ~StorageModel() = default;

    virtual int periods() const = 0;

    // Strictly increasing states at which the value function is tabulated.
    virtual std::vector<double> grid(int nodes) const = 0;

    // States that can be reached at the end of period t, starting from state s.
    virtual Range reach(int t, double s) const = 0;

    // Money earned (negative if spent) by moving from s to next in period t.
    // It must be piecewise linear in next.
    virtual double reward(int t, double s, double next) const = 0;

    // Appends the values of next where the slope of reward changes. Values
    // outside reach() are ignored. If two options tie, these are preferred.
    virtual void kinks(int t, double s, std::vector<double>& out) const;

    // Value of ending the horizon in state s.
    virtual double terminal(double s) const;
};
