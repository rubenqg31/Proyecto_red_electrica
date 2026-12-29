// Profit of a battery with real prices, with and without knowing the future.
//
// Usage: battery_year prices.csv [power capacity efficiency]
// Each line of the file is "day,hours,price", in order, for example
// 2025-01-01,1,134.92. Lines of the same day must be together.

#include <cstdio>
#include <cstdlib>
#include <exception>
#include <fstream>
#include <iostream>
#include <sstream>
#include <stdexcept>
#include <string>

#include "strategy.hpp"

int main(int argc, char** argv) try {
    if (argc != 2 && argc != 5) {
        std::cerr << "usage: battery_year prices.csv [power capacity efficiency]\n";
        return 2;
    }
    Battery battery{4, 1, 0.85};
    if (argc == 5) battery = {std::stod(argv[3]), std::stod(argv[2]), std::stod(argv[4])};

    std::ifstream file(argv[1]);
    if (!file) throw std::runtime_error("cannot open the price file");
    std::vector<Day> days;
    std::vector<MarketPeriod> all;
    std::string line, current;
    while (std::getline(file, line)) {
        std::istringstream fields(line);
        std::string day, hours, price;
        if (!std::getline(fields, day, ',') || !std::getline(fields, hours, ',') ||
            !std::getline(fields, price))
            throw std::runtime_error("bad line: " + line);
        if (days.empty() || day != current) days.emplace_back();
        current = day;
        days.back().push_back({std::stod(price), std::stod(hours)});
        all.push_back(days.back().back());
    }

    const Plan perfect = optimize(BatteryModel(battery, all), 0);
    const StrategyRun blind = run_day_ahead(battery, days, average_of_last_days(7));
    std::printf("days                 %zu\n", days.size());
    std::printf("prices known         %.0f EUR (table: %.0f)\n", perfect.value, perfect.table_value);
    std::printf("prices not known     %.0f EUR\n", blind.money);
} catch (const std::exception& error) {
    std::cerr << "error: " << error.what() << '\n';
    return 1;
}
