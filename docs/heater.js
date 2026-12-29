"use strict";
{
  const value = (id) => +$(id).value;
  const SLIDERS = {
    litres: (x) => `${x} L`,
    morning: (x) => `${x}`,
    evening: (x) => `${x}`,
    power: (x) => `${number(x, 1)} kW`,
    setpoint: (x) => `${x} °C`,
    shower: (x) => `${x} L`,
    loss: (x) => `${number(x, 1)} kWh`,
  };
  // A second window has to save at least this much a year to be worth the bother.
  const WORTH_A_WINDOW = 5;

  let prices = null;   // of the year on screen: {year, days, price, clock, last}
  let result = null;
  let averages = [];
  let hovered = -1;
  let running = null;
  let lossChosen = false;
  const years = new Map();
  const answers = new Map();

  // ---- Prices ------------------------------------------------------------

  // VAT and electricity tax. Both were cut from 22 March to 31 May 2026.
  function taxes(date) {
    const cut = date >= new Date(2026, 2, 22) && date < new Date(2026, 5, 1);
    return cut ? 1.10 * 1.005 : 1.21 * 1.0511269632;
  }

  function readPrices(days, year) {
    const price = [], clock = [];
    let last;
    days.forEach((list, d) => {
      last = new Date(year, 0, 1 + d);
      const factor = taxes(last) / 1000;
      list.forEach((p, i) => {
        price.push(p * factor);
        clock.push(clockTime(i, list.length));
      });
    });
    return { year, days: days.length, price, clock, last };
  }

  function showBusy() {
    for (const id of ["answer", "answer-note", "heater-chart", "costs"]) $(id).classList.add("busy");
  }

  async function loadYear(year) {
    if (!years.has(year)) {
      showBusy();
      const answer = await fetch(`pvpc-${year}.json`);
      if (!answer.ok) throw new Error(`prices: ${answer.status}`);
      years.set(year, readPrices((await answer.json()).days, year));
    }
    if (value("year") !== year) return;
    prices = years.get(year);
    for (const node of document.querySelectorAll(".year-name")) node.textContent = year;
    $("data-range").textContent = `Los de ${year} van del 1 de enero al ${
      prices.last.toLocaleDateString("es-ES", { day: "numeric", month: "long" })}.`;
    solve();
  }

  // ---- Engine ------------------------------------------------------------

  const worker = new Worker("heater-worker.js");

  function fail(error) {
    console.error(error);
    $("answer").textContent = "Error";
    $("answer-note").textContent = "No se ha podido hacer el cálculo. Prueba a recargar la página.";
  }

  function solve() {
    if (!prices) return;
    const showers = Array(24).fill(0);
    showers[value("morning-hour")] += value("morning") * value("shower");
    showers[value("evening-hour")] += value("evening") * value("shower");
    const input = { litres: value("litres"), power: value("power"), loss: value("loss"),
                    setpoint: value("setpoint"), showers };
    const key = JSON.stringify([prices.year, input]);
    if (answers.has(key)) {
      result = answers.get(key);
      document.querySelectorAll(".busy").forEach((node) => node.classList.remove("busy"));
      render();
      return;
    }
    showBusy();
    if (running) return;
    running = key;
    worker.postMessage({ key, ...input, price: prices.price, clock: prices.clock });
  }

  worker.onmessage = ({ data }) => {
    running = null;
    if (data.error) return fail(data.error);
    answers.set(data.key, data.runs);
    solve();
  };
  worker.onerror = (event) => fail(event.message);

  // ---- Drawing -----------------------------------------------------------

  const yearly = (cost) => cost * 365 / prices.days;
  const hourRange = ([start, length]) => `de ${start} a ${(start + length) % 24} h`;
  const isOn = (windows, hour) =>
    windows.some(([start, length]) => (hour - start + 24) % 24 < length);

  // The timer to recommend: one window, unless a second one clearly pays off.
  function recommended() {
    const { one, two } = result;
    const better = two.cold < one.cold || two.below < one.below ||
      (two.cold === one.cold && two.below === one.below && yearly(one.cost - two.cost) > WORTH_A_WINDOW);
    return better ? two : one;
  }

  function hourlyAverages(run) {
    const hours = Array.from({ length: 24 }, () => ({ count: 0, price: 0, temp: 0 }));
    prices.clock.forEach((h, t) => {
      hours[h].count += 1;
      hours[h].price += prices.price[t] * 100;
      hours[h].temp += run.temp[t];
    });
    return hours.map(({ count, price, temp }, h) =>
      ({ price: price / count, temp: temp / count, on: isOn(run.windows, h) }));
  }

  function drawAnswer(timer) {
    const text = timer.windows.map(hourRange).join(" y ");
    const saving = yearly(result.thermostat.cost - timer.cost);
    const always = timer.windows[0][1] === 24;
    if (timer.cold > 0) {
      // Whoever gets cold water also spends less, so no saving is shown.
      $("answer").textContent = "Se queda corto";
      $("answer-note").textContent = "Ese termo no da agua caliente para todas las duchas.";
    } else {
      $("answer").textContent = always ? "Siempre encendido" : text[0].toUpperCase() + text.slice(1);
      $("answer-note").textContent = `con el termostato a ${timer.setpoint} °C. ` +
        (saving > 0 ? `Ahorras unos ${money(saving)} al año.` : "No ahorras frente a lo que haces ahora.");
    }

    const warning = $("warning");
    const small = result.thermostat.cold > 0 && timer.cold > 0;
    warning.hidden = timer.cold === 0 && timer.below === 0;
    warning.textContent = timer.cold > 0
      ? `Con este termo no hay agua caliente para todas las duchas: en ${number(timer.cold)} ocasiones del año alguien se queda corto` +
        (small ? ", aunque lo dejes siempre encendido. Prueba con un termo mayor o con duchas más cortas." : ". Mejor déjalo siempre encendido.")
      : `Con este horario, ${number(timer.below)} días del año el agua no llega a 60 °C.`;
  }

  function drawDay(timer) {
    const chart = $("heater-chart");
    const width = chart.clientWidth, height = 490, left = 44, right = 4;
    const priceTop = 34, priceBottom = 210, tempTop = 276, tempBottom = 450;
    chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const x = (h) => left + (width - left - right) * h / 24;
    const slot = x(1) - x(0), bar = Math.min(34, slot * 0.74);
    const top = Math.ceil(Math.max(...averages.map((a) => a.price)) / 10) * 10;
    const y = (price) => priceBottom - (priceBottom - priceTop) * price / top;
    const LOW = 30, HIGH = 80;
    const yTemp = (temp) => tempBottom - (tempBottom - tempTop) * (temp - LOW) / (HIGH - LOW);

    const nodes = [svg("text", { x: 0, y: 14, class: "name" }, "Precio medio (cént./kWh)"),
                   svg("text", { x: 0, y: tempTop - 22, class: "name" }, "Temperatura media del agua (°C)")];
    const line = (at, text) => nodes.push(
      svg("line", { x1: left, x2: width - right, y1: at, y2: at, stroke: "var(--line)" }),
      svg("text", { x: left - 8, y: at + 4, "text-anchor": "end" }, text));
    for (let price = 0; price <= top; price += 10) line(y(price), number(price));
    for (const temp of [40, 60, 80]) line(yTemp(temp), temp);
    averages.forEach((a, h) => {
      nodes.push(svg("rect", { x: x(h) + (slot - bar) / 2, width: bar, y: y(a.price), height: y(0) - y(a.price), rx: 4,
                               fill: a.on ? "var(--buy)" : "var(--idle)", opacity: hovered < 0 || hovered === h ? 1 : 0.45 }));
      if (a.on) nodes.push(svg("rect", { x: x(h), width: slot, y: tempTop, height: tempBottom - tempTop, fill: "var(--buy)", opacity: 0.1 }));
    });
    const points = [...averages.map((a, h) => `${x(h)},${yTemp(a.temp)}`), `${x(24)},${yTemp(averages[0].temp)}`].join(" ");
    nodes.push(svg("polyline", { points, fill: "none", stroke: "var(--ink)", "stroke-width": 2, "stroke-linejoin": "round" }));
    for (const part of ["morning", "evening"]) {
      const count = value(part), h = value(`${part}-hour`);
      if (!count) continue;
      const at = yTemp(averages[h].temp);
      nodes.push(svg("circle", { cx: x(h), cy: at, r: 6, fill: "var(--ink)", stroke: "var(--bg)", "stroke-width": 2 }),
                 svg("text", { x: x(h), y: at - 14, class: "name", "text-anchor": "middle" }, count === 1 ? "1 ducha" : `${count} duchas`));
    }
    if (hovered >= 0)
      nodes.push(svg("line", { x1: x(hovered), x2: x(hovered), y1: tempTop, y2: tempBottom, stroke: "var(--soft)" }));
    for (let h = 0; h <= 24; h += width < 560 ? 6 : 3)
      nodes.push(svg("text", { x: x(h), y: height - 12, "text-anchor": h === 24 ? "end" : h ? "middle" : "start" }, `${h} h`));
    chart.replaceChildren(...nodes);
    if (hovered >= 0) return;

    const mean = (list) => list.reduce((sum, a) => sum + a.price, 0) / list.length;
    const on = averages.filter((a) => a.on);
    $("day-title").textContent = `Enciende el termo cuando la luz cuesta ${number(mean(on))} céntimos, no ${number(mean(averages))}`;
    $("day-text").textContent = timer.setpoint > value("setpoint")
      ? `Un día medio con ese horario. El termostato sube a ${timer.setpoint} °C: el agua más caliente pierde algo más de calor, pero así aguanta sin encenderse en las horas caras.`
      : "Un día medio con ese horario. El termo solo gasta mientras calienta: cuando el agua llega a su temperatura, se para solo.";
    $("heater-table").replaceChildren(...averages.map((a, h) => {
      const row = element("tr");
      for (const text of [`${h} a ${h + 1} h`, number(a.price, 1), number(a.temp), a.on ? "encendido" : "apagado"])
        row.append(element("td", text));
      return row;
    }));
  }

  function drawCosts(timer) {
    const { thermostat, plan } = result;
    const rows = [
      [`Siempre encendido, a ${value("setpoint")} °C`, thermostat.cost, ""],
      [`Con el horario fijo, ${timer.windows.map(hourRange).join(" y ")}`, timer.cost, "mine"],
      ["Cambiando cada día, sabiendo todos los precios", plan.cost, ""],
    ];
    const top = Math.max(...rows.map(([, cost]) => cost));
    $("costs").replaceChildren(...rows.map(([label, cost, className]) => {
      const row = element("div", undefined, className), bar = element("i");
      bar.style.width = `${Math.max(0, cost) / top * 100}%`;
      row.append(element("span", label), element("strong", money(yearly(cost))), bar);
      return row;
    }));
    const left = yearly(timer.cost - plan.cost);
    $("cost-title").textContent = timer.cold > 0 ? "Lo que cuesta al año" : `De ${money(yearly(thermostat.cost))} a ${money(yearly(timer.cost))} al año`;
    $("cost-text").textContent = timer.cold > 0 || plan.cold > 0
      ? "Los costes no son comparables del todo, porque falta agua caliente en algunas duchas."
      : `Es solo lo que gasta el termo. Cambiar el horario cada día, según los precios, ahorraría como mucho ${money(left)} más.`;
  }

  function render() {
    const timer = recommended();
    averages = hourlyAverages(timer);
    drawAnswer(timer);
    drawDay(timer);
    // The level is the heat in the tank: empty at 15 C, full at 75 C.
    headerDay.play(averages.map(({ price, on }, h) => ({
      level: (averages[(h + 1) % 24].temp - 15) / 60,
      text: `${hourName(h)} · ${on ? "encendido" : "apagado"} · agua a ${number(averages[(h + 1) % 24].temp)} °C · luz a ${number(price)} cént.`,
    })));
    drawCosts(timer);
  }

  // ---- Events ------------------------------------------------------------

  function drawControls() {
    // Typical heat loss for the size, until the person sets their own.
    if (!lossChosen) $("loss").value = 0.5 + 0.011 * value("litres");
    for (const [id, text] of Object.entries(SLIDERS)) $(`${id}-out`).textContent = text(value(id));
  }

  function hover(h, px, py) {
    if (!result || !averages.length) return;
    hovered = h;
    drawDay(recommended());
    if (h < 0) return hideTip();
    const { price, temp, on } = averages[h];
    showTip(`De ${h} a ${h + 1} h\n${number(price, 1)} cént./kWh\nAgua a ${number(temp)} °C al empezar\nTermo ${on ? "encendido" : "apagado"}`, px, py);
  }

  $("loss").addEventListener("input", () => { lossChosen = true; });
  for (const id of Object.keys(SLIDERS)) $(id).addEventListener("input", () => { drawControls(); solve(); });
  for (const id of ["morning-hour", "evening-hour"]) $(id).addEventListener("change", solve);
  $("year").addEventListener("change", () => loadYear(value("year")).catch(fail));

  const chart = $("heater-chart");
  chart.addEventListener("pointermove", (event) => {
    const box = chart.getBoundingClientRect();
    const h = Math.floor((event.clientX - box.left - 44) / (box.width - 48) * 24);
    hover(h >= 0 && h < 24 ? h : -1, event.clientX, event.clientY);
  });
  chart.addEventListener("pointerleave", () => hover(-1));
  chart.addEventListener("blur", () => hover(-1));
  chart.addEventListener("keydown", (event) => {
    const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
    if (!move) return;
    event.preventDefault();
    const h = Math.max(0, Math.min(23, hovered + move)), box = chart.getBoundingClientRect();
    hover(h, box.left + 44 + (box.width - 48) * h / 24, box.top + 100);
  });
  const resized = new ResizeObserver(() => { if (averages.length) drawDay(recommended()); });
  resized.observe(chart);
  addEventListener("scroll", hideTip, { passive: true });

  drawControls();
  loadYear(value("year")).catch(fail);
}
