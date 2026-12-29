# Proyecto: batería y red eléctrica

## Objetivo

Una web pública y útil que responda cuándo conviene cargar algo que guarda energía, y cuánto dinero supone. Un solo motor en C++ (`optimizer`) y tres casos:

| Caso | Pregunta de la web |
| --- | --- |
| Batería industrial | ¿Cuánto habría ganado en España en 2026 (o en 2025), y cuánto se pierde por no conocer los precios futuros? |
| Termo eléctrico | ¿A qué horas lo enciendo, según mis litros y mis duchas, y cuánto ahorro? |
| Casa con placas | ¿Me compensa una batería? La respuesta puede ser «no». |

Además de útil, tiene que poder defenderse en una entrevista: lo que cuenta es saber por qué el resultado es correcto y hasta dónde vale. Cada caso se publica por separado.

## Cómo trabajar conmigo

- El objetivo es una página web útil y bien hecha. El código lo escribe Claude, también el motor (cambio del 29 de diciembre de 2026).
- Ve por tandas: primero el motor, después la web.
- Mi nivel de C++ es intermedio.
- Sé crítico: prefiero que encuentres un fallo a que me des la razón.
- Primero la intuición, después la matemática con hipótesis explícitas.
- Explícame en español. El código, los comentarios y el README van en inglés; corrige mi inglés técnico.
- No pases al paso siguiente si el actual no supera sus pruebas.

## Modelo de la batería

- S: capacidad (MWh). P: potencia máxima (MW). dt: duración del periodo (h); va con cada periodo y no con la batería, porque en 2025 cambia de 1 h a 15 min. η: rendimiento de un ciclo completo, aplicado solo al cargar.
- x es siempre la energía intercambiada con la red en el periodo (MWh, x ≥ 0).
- Comprar x MWh cuesta precio · x y la carga sube x · η. Vender x MWh ingresa precio · x y la carga baja x.
- La carga está siempre entre 0 y S. La energía intercambiada con la red por periodo no supera P · dt.
- No se puede cargar y vender en el mismo periodo.
- La batería empieza vacía y la energía que sobra al final vale 0.
- Supuestos: la batería no altera el precio; se ignoran peajes, impuestos y otros mercados.

## Piezas en C++ (`engine/`)

- `battery`: `step` aplica una acción y devuelve la carga nueva, el dinero y si era posible. No decide nada.
- `storage_model`: lo que `optimizer` necesita saber de algo que guarda energía. La decisión es siempre el estado al final del periodo.
- `optimizer`: programación dinámica del último periodo al primero, con todos los precios conocidos. No sabe si planifica una batería, un termo o una casa.
- `water_heater`: el termo, con el plan óptimo, un termostato y el mejor temporizador fijo (uno o dos ratos al día y varias temperaturas).
- `home`: casa con placas y batería, y el tope de compensación de cada factura.
- `strategy`: opera un día entero sin conocer sus precios. La previsión solo recibe los días anteriores.
- `tests/engine_tests.cpp`: las pruebas. `tools/battery_year.cpp`: beneficio de una batería con un fichero de precios.

Compilar y probar: `cmake -S . -B build && cmake --build build && ./build/engine_tests`

## Web (`docs/`)

- HTML, CSS y JavaScript sin librerías. Se publica con GitHub Pages desde la carpeta `docs/` de `main`.
- `web/battery_api.cpp`, `web/heater_api.cpp` y `web/home_api.cpp` son la puerta entre el motor y JavaScript: una función cada uno, `plan_battery`, `compare_heater` y `compare_home`.
- `index.html` y `cover.js` son la portada: qué hace la web, por qué cambia el precio y los tres casos. `bateria.html`, `app.js` y `worker.js` son la batería; `termo.html`, `heater.js` y `heater-worker.js`, el termo; `placas.html`, `home.js` y `home-worker.js`, la casa. `common.js` y `style.css` son de todas.
- `web/build.sh` compila el motor a WebAssembly y genera `docs/engine.js`. Hay que volver a ejecutarlo si cambia algo en `engine/`; `engine.js` no se edita a mano.
- Antes de publicar un cambio en un `.js` o `.css` de `docs/`, ejecutar `web/version.sh`. Si no, el navegador mezcla la página nueva con archivos antiguos que tiene guardados, y se ve sin colores.
- `docs/worker.js` ejecuta el motor en segundo plano, siempre para 1 MW. `docs/app.js` multiplica por la potencia y dibuja.
- `docs/prices-2026.json` (el que sale por defecto) y `docs/prices-2025.json` salen de `tools/fetch_prices.py`. El de 2026 llega hasta el 30 de diciembre: hay que volver a descargarlo cuando acabe el año.
- Probar en local: `python3 -m http.server -d docs` y abrir http://localhost:8000. Abrir `index.html` con doble clic no funciona.

## Los otros dos casos

**Termo.** Guarda calor. No puede vender.

- Estado: la temperatura T del agua, supuesta uniforme. C = litros · 0,001163 kWh/°C.
- Se enfría hacia la temperatura ambiente Ta: T pasa a Ta + (T − Ta) · e^(−UA · dt / C), con UA en kWh/(h·°C).
- Calentar gasta x kWh, sube T en x / C y cuesta precio · x. Límites: la potencia de la resistencia y la temperatura máxima.
- Cada ducha resta energía a una hora fija, y el agua tiene que seguir bastante caliente.
- Orden dentro de un periodo: ducha, enfriamiento, calentamiento. El calor de un periodo no se enfría hasta el siguiente.
- El plan óptimo tiene que llegar a 60 °C cada día a una hora fija, y se prueban las horas. Así el estado sigue siendo solo la temperatura, sin tener que recordar si ese día ya llegó.
- Impuestos: IVA 21 % e impuesto eléctrico 5,11 %, salvo del 22 de marzo al 31 de mayo de 2026 (10 % y 0,5 %).
- El precio PVPC de mañana se publica la tarde anterior, así que usar `optimizer` con los precios de mañana no es hacer trampa. La batería industrial oferta antes de conocer el precio y por eso necesita `strategy`.

**Casa con placas.** Batería, consumo y producción solar. Vender paga menos que lo que cuesta comprar. Guardar un excedente compensa solo si η · precio de compra > precio de venta.

La página (`placas.html`):

- La persona pone su consumo al año, los kWp de placas, su zona y el tamaño y precio de la batería. La página responde sí o no, cuánto ahorra al año, en cuántos años se paga y el precio máximo al que compensaría.
- Compara tres casos: sin batería, batería con la regla normal (guarda lo que sobra y lo usa cuando falta) y plan óptimo con todo conocido. La respuesta sale de la regla normal; el óptimo solo dice cuánto falta por ganar.
- En el motor: `run_self_consumption` es la regla normal, `plan_home` el óptimo y `capped_cost` la factura.
- Factura (Real Decreto 244/2019, artículo 14): cada excedente se paga al precio del mercado de su hora, se resta antes de impuestos y como mucho deja a cero la energía comprada en el mes. No descuenta peajes ni cargos (`toll`). Se ignora el coste de los desvíos, que es pequeño.
- Consumo: perfil horario P2.0TD oficial, que `tools/make_load.py` saca del BOE y se multiplica por el consumo anual. Es un perfil medio de muchas casas: una casa real tiene más picos.
- Sol: NASA POWER, con las nubes reales de cada hora (`tools/fetch_solar.py`). Llega con unos tres meses de retraso: las horas que faltan de 2026 se copian de 2025, y hay que volver a descargarlo. Se eligió en vez de PVGIS porque el sol es del mismo año que los precios.
- Suposiciones propias, sin fuente: el 78 % de la producción ideal llega a la casa, y la batería tarda 2 horas en llenarse, con un máximo de 5 kW. Los 10 años son la garantía de la Huawei LUNA2000.

## Pruebas con resultado conocido

Con S = 1 MWh, η = 0,85 y sin límite de potencia:

- Llenar desde vacía a 10 €/MWh (comprar x = 1/η ≈ 1,176 MWh): carga 1, dinero −11,76 €.
- Vaciar desde llena a 60 €/MWh: carga 0, dinero +60 €.
- Vender estando vacía: se rechaza.
- Precio constante y positivo: ganancia 0.
- Dos precios p1 y p2, con p2 ≥ 0: gana S · (p2 − p1/η) si η · p2 > p1; si no, 0.
- Precios 10, 60, 40, 120, 30: ganancia 121,18 €.

Termo:

- Calentar 80 L de 15 a 60 °C: 4,19 kWh.
- 80 L a 65 °C, apagado 8 h, ambiente a 20 °C y pérdidas de 1,38 kWh/día a esa temperatura: baja a 60,3 °C.
- Hacen falta 2 kWh al final, con precios 10 y 20 cént./kWh, y entre los dos periodos se conserva el 90 %: calentar antes, 22,2 cént. Con precios 10 y 10,5: esperar, 21 cént.

Casa (η = 0,85):

- Sobra 1 kWh a mediodía y falta 1 kWh por la noche; comprar a 18 y vender a 5 cént./kWh: guardarlo ahorra 10,3 cént. Con η = 0,2: ahorro 0.
- Sin consumo ni placas, y comprando y vendiendo al mismo precio 10, 60, 40, 120, 30: 121,18 €, igual que la batería sola.

## Datos

- Mercado (OMIE), un fichero por día: `https://www.omie.es/es/file-download?parents=marginalpdbc&filename=marginalpdbc_AAAAMMDD.1`. Columnas: año, mes, día, periodo, Portugal, España.
- Cuando un día se vuelve a publicar solo se puede descargar la última versión (`.3` el 30 de octubre y `.2` el 27 de noviembre); las otras dan error 404. `tools/fetch_prices.py` ya lo tiene en cuenta.
- 24 periodos por día hasta el 30 de septiembre de 2025 y 96 desde el 1 de octubre. En los cambios de hora, 23 o 92 en marzo y 100 en octubre.
- PVPC: `https://api.esios.ree.es/archives/70/download_json?date=AAAA-MM-DD`, campo `PCB`, en €/MWh y sin impuestos. Si se piden muchos días seguidos, la web bloquea las descargas (error 403): `tools/fetch_pvpc.py` va despacio y continúa donde se quedó. Desde la nube de Claude bloquea incluso yendo despacio. Permite peticiones desde el navegador (CORS).

## Referencias para contrastar

Para comparar resultados, no para copiarlos en las pruebas.

- Batería de 1 MW y 4 MWh, η = 0,85, precios de 2025 conocidos: 123.562 € con `optimizer`; un programa lineal independiente da un máximo de 123.602 €. Sin conocer los precios (`strategy`, media de los 7 días anteriores): unos 113.700 €. Con los de 2026 hasta el 30 de diciembre: 173.806 € y unos 162.400 €. Modo Energy cita unos 130.000 € por MW.
- Casa en Madrid con 3.500 kWh al año, 4 kWp y batería de 5 kWh, precios de 2026: 267 € sin batería y 80 € con ella. Un cálculo aparte en Python da lo mismo.
- Termo de 80 L, 1,5 kW, dos duchas al día: el plan óptimo ahorra unos 100–120 €/año frente a un termostato a 65 °C, con impuestos. Un temporizador fijo bien elegido consigue casi todo ese ahorro.

## Trampas

- Usar en `strategy` un precio que aún no se conocía invalida el resultado.
- Con periodos de 15 minutos, la energía máxima por periodo es P · dt, no P.
- El ahorro del termo se compara con un termostato normal y con un temporizador fijo, no con el peor horario.
- La web no debe recomendar guardar el agua por debajo de 60 °C (legionela).
- La compensación de excedentes tiene un tope en cada factura, y eso une todas las horas del mes.

## Estado (29 de diciembre de 2026)

- [x] Motor en C++: batería, óptimo, termo, casa y estrategia, con pruebas
- [x] Precios del mercado de 2025 y 2026 en `docs/`
- [x] Precios PVPC de 2025 y 2026, para el termo y la casa
- [x] Web de la batería industrial, hecha
- [x] GitHub Pages activado, desde `docs/`
- [x] Web del termo y portada, hechas
- [x] Web de la casa con placas, hecha
- [ ] Volver a descargar el sol y los precios de 2026 cuando estén completos
- [ ] Comparar el termo con una semana medida en uno real
- [ ] Después: varias zonas de red unidas por cables limitados, y dónde conviene poner la batería
