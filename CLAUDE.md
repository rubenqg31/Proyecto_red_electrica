# Proyecto: batería y red eléctrica

Pregunta de la versión 1: ¿cuánto habría ganado una batería en España en un año, y cuánto se pierde por no conocer los precios futuros?

## Cómo trabajar conmigo

- El modelo y los algoritmos (`bateria`, `optimo`, `estrategia`) los escribo yo. No escribas código, ni esqueletos, salvo que te lo pida: dame pistas, preguntas y revisión.
- Mi nivel de C++ es intermedio.
- Sé crítico: prefiero que encuentres un fallo a que me des la razón.
- Primero la intuición, después la matemática con hipótesis explícitas.
- Explícame en español. El código, los comentarios y el README van en inglés; corrige mi inglés técnico.
- No pases al paso siguiente si el actual no supera sus pruebas.

## Modelo

- S: capacidad (MWh). P: potencia máxima (MW). dt: duración del periodo (h). η: rendimiento de un ciclo completo, aplicado solo al cargar.
- x es siempre la energía intercambiada con la red en el periodo (MWh, x ≥ 0).
- Comprar x MWh cuesta precio · x y la carga sube x · η. Vender x MWh ingresa precio · x y la carga baja x.
- La carga está siempre entre 0 y S. La energía intercambiada con la red por periodo no supera P · dt.
- No se puede cargar y vender en el mismo periodo.
- La batería empieza vacía y la energía que sobra al final vale 0.
- Supuestos: la batería no altera el precio; se ignoran peajes, impuestos y otros mercados.

## Piezas en C++

- `bateria`: dada la carga, una acción y el precio, devuelve la carga nueva y el dinero, y dice si la acción es posible. No decide nada.
- `optimo`: programación dinámica del último periodo al primero, con todos los precios conocidos. Usa `bateria`.
- `estrategia` (más adelante): decide sin ver precios futuros. Usa la misma `bateria`.

## Pruebas con resultado conocido

Con S = 1 MWh, η = 0,85 y sin límite de potencia:

- Llenar desde vacía a 10 €/MWh (comprar x = 1/η ≈ 1,176 MWh): carga 1, dinero −11,76 €.
- Vaciar desde llena a 60 €/MWh: carga 0, dinero +60 €.
- Vender estando vacía: se rechaza.
- Precio constante y positivo: ganancia 0.
- Dos precios p1 y p2, con p2 ≥ 0: gana S · (p2 − p1/η) si η · p2 > p1; si no, 0.
- Precios 10, 60, 40, 120, 30: ganancia 121,18 €.

## Estado (23 de diciembre de 2026)

- [ ] `bateria` con precios inventados (paso actual)
- [ ] `optimo` y la prueba de 121,18 €
- [ ] Precios reales de España de 2025
- [ ] `estrategia`
- [ ] Web y README en inglés
