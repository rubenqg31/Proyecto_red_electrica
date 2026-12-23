#pragma once

#include <iostream>
#include <cmath>
#include <stdexcept>

struct t_bat
{
    double S;
    double P;
    double eta;
    double dt;
};
struct t_estado
{
    double carga;
    double accion;
    double dinero;
    bool valido;
};


/*
// Fixed physical parameters of the battery. They do not change during a
// simulation. The state of charge is NOT stored here: it is passed as an
// argument, so the same parameters can be used to evaluate any charge level.
//class BatteryParams
{
public:
    // Throws std::invalid_argument if any value makes no physical sense.
    // To model "no power limit", pass P = INFINITY.
    BatteryParams(double S, double P, double eta, double dt)
        : S_(S), P_(P), eta_(eta), dt_(dt)
    {
        // Written as !(x > 0) instead of x <= 0 so that NaN is rejected too.
        if (!(S_ > 0) || !std::isfinite(S_))
            throw std::invalid_argument("S must be positive and finite");
        if (!(P_ > 0))
            throw std::invalid_argument("P must be positive (INFINITY allowed)");
        if (!(eta_ > 0) || eta_ > 1)
            throw std::invalid_argument("eta must be in (0, 1]");
        if (!(dt_ > 0) || !std::isfinite(dt_))
            throw std::invalid_argument("dt must be positive and finite");
    }

    double capacity() const { return S_; }    // MWh
    double power() const { return P_; }       // MW
    double efficiency() const { return eta_; } // round-trip, applied on charge
    double dt() const { return dt_; }         // h

private:
    double S_;   // MWh
    double P_;   // MW
    double eta_; // round-trip efficiency, (0, 1]
    double dt_;  // h
};
*/

