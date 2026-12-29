#pragma once

#include <vector>

#include "storage_model.hpp"

// Units: litres, kW, kWh, degrees Celsius, hours and EUR/kWh.
struct WaterHeater {
    double litres;
    double power;
    double loss;         // UA, in kWh per hour and degree above ambient
    double ambient;      // temperature of the room
    double cold_water;   // temperature of the water that enters the tank
    double max_temp;     // the tank is never heated above this
};

struct HeaterPeriod {
    double price;
    double hours;
    double draw = 0;             // kWh taken by showers at the start of the period
    double min_start_temp = -1000;  // temperature needed before the draw
};

void validate(const WaterHeater& heater);

// kWh needed to warm the whole tank by one degree.
double heat_capacity(const WaterHeater& heater);

// UA of a tank that loses kwh_per_day when kept degrees above ambient.
double loss_coefficient(double kwh_per_day, double degrees);

// Heat used by a shower: litres of mixed water at use_temp.
double shower_energy(double litres, double use_temp, double cold_water);

// Temperature after the draw and the losses of a period, before any heating.
//
// Order within a period: showers, losses, heating. The water has one uniform
// temperature. Heat added during a period does not cool until the next one, so
// losses are slightly underestimated (about 0.7 % of the heat for an 80 L tank
// and 1 h periods), and a shower cannot use the heat of its own period.
double unheated_temp(const WaterHeater& heater, const HeaterPeriod& period, double temp);

struct HeaterRun {
    std::vector<double> temp;    // one more value than periods
    std::vector<double> energy;  // kWh bought in each period
    double cost = 0;
    int cold_periods = 0;        // periods that started below min_start_temp
};

// Cheapest plan with every price known. Needing hot water is a very expensive
// penalty instead of a hard limit, so there is always an answer: check
// cold_periods. The horizon must end with some requirement (final_min_temp);
// otherwise the plan leaves the tank cold and the saving is not real.
HeaterRun plan_heater(const WaterHeater& heater, const std::vector<HeaterPeriod>& periods,
                      double initial_temp, double final_min_temp, int nodes = 401);

// Heats to setpoint whenever the power is on. An empty mask means always on,
// which is a plain thermostat.
HeaterRun run_thermostat(const WaterHeater& heater, const std::vector<HeaterPeriod>& periods,
                         double initial_temp, double setpoint,
                         const std::vector<bool>& on = {});

// The same switch-on window every day, in clock hours. It may cross midnight.
struct Timer {
    int start;  // 0..23
    int length; // 1..24
};

// Power-on mask of a timer. The first period starts at 00:00, and every day
// must last 24 h: with clock changes, plan each stretch of the year separately.
std::vector<bool> timer_mask(const std::vector<HeaterPeriod>& periods, const Timer& timer);

struct TimerResult {
    Timer timer;
    HeaterRun run;
};

// Best single daily window, by trying all of them. It minimises cold periods
// first and cost second. The final temperature can differ between timers, so
// use many days, or the leftover heat will distort the comparison.
TimerResult best_timer(const WaterHeater& heater, const std::vector<HeaterPeriod>& periods,
                       double initial_temp, double setpoint);
