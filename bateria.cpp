#include <iostream>
#include <cmath>
#include "TAD.h"
t_estado bateria (t_bat bater, t_estado estado,double x, double precio ){ 
    // ponemos &carga porque la vamos a variar dentro de la funcion
    // ponemos de inputs las ctes para poder modificarlas posteriormente
       t_estado estado_n;
       estado_n.carga=estado.carga;
       estado_n.accion=estado.accion;
       estado_n.valido=estado.valido;
       estado_n.dinero=0;
    double max_e=bater.dt*bater.P;
    if (max_e<x || x<0)
    {
        estado_n.valido=false;
        return estado_n;
    }
    
    if (estado.accion==0) // comprar
    {
        if (estado.carga + x*bater.eta > bater.S)
        {
            estado_n.valido=false;
             estado_n.dinero=0;
            return estado_n;
        }
        else {
            estado_n.valido=true;
        }
        
      estado_n.dinero= -(x*precio);  
      estado_n.carga=estado.carga+x*bater.eta;
    }
    else if (estado.accion==1) // vender
    {
        if (estado.carga -x<0)
        {
            estado_n.valido=false;
             estado_n.dinero=0;
            return estado_n;
        }
        else{
            estado_n.valido=true;
        }
        estado_n.dinero=x*precio;
        estado_n.carga=est.carga-x;
    }
    else 
    {
        estado_n.dinero=0;
        estado_n.valido=true;
    }
    return estado_n;
    }