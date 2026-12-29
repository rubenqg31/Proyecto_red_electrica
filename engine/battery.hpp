#pragma once

#include <vector>

#include "optimizer.hpp"
#include "storage_model.hpp"

// Units: energy, power and price must be consistent, for example MWh, MW and
// EUR/MWh, or kWh, kW and EUR/kWh.
struct Battery {
    double capacity;    // S
    double power;       // P, limit on the grid side; INFINITY means no limit
    double efficiency;  // round trip, in (0, 1], applied when charging
};

// Throws std::invalid_argument if the parameters make no physical sense.
void validate(const Battery& battery);

struct MarketPeriod {
    double price;
    double hours;  // stored per period: Spain moved from 1 h to 15 min in 2025
};

enum class Action { idle, buy, sell };

struct BatteryStep {
    double charge;
    double money;
    bool feasible;  // if false, the charge is unchanged and the money is 0
};

// Applies one action to the battery. It takes no decisions.
// energy is always measured at the grid connection and is never negative.
BatteryStep step(const Battery& battery, double charge, Action action, double energy,
                 const MarketPeriod& period);

// Energy exchanged with the grid to move the charge: > 0 bought, < 0 sold.
double grid_energy(const Battery& battery, double charge, double next);

// Charges that can be reached in one period.
StorageModel::Range reachable_charge(const Battery& battery, double charge, double hours);

class BatteryModel : public StorageModel {
public:
    BatteryModel(Battery battery, std::vector<MarketPeriod> periods);

    int periods() const override;
    std::vector<double> grid(int nodes) const override;
    Range reach(int t, double s) const override;
    double reward(int t, double s, double next) const override;
    void kinks(int t, double s, std::vector<double>& out) const override;

private:
    Battery battery_;
    std::vector<MarketPeriod> periods_;
};

// Uniform grid from lo to hi, both included.
std::vector<double> uniform_grid(double lo, double hi, int nodes);
