"use strict";
{
  const $ = (id) => document.getElementById(id);
  const root = document.documentElement;
  const SVG = "http://www.w3.org/2000/svg";
  const MONTHS = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto",
                  "septiembre", "octubre", "noviembre", "diciembre"];

  const number = (value, digits = 0) => {
    const text = value.toLocaleString("es-ES", {
      minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: "always",
    });
    return /^-[0,]+$/.test(text) ? text.slice(1) : text;
  };
  const money = (value) => number(value) + " €";
  const rounded = (value) => money(Math.round(value / 100) * 100);
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (className) node.className = className;
    return node;
  };

  // ---- State -------------------------------------------------------------

  let days = [];        // days[d].periods[i] = {t, price, hours, clock}
  let result = null;    // last answer of the engine, for 1 MW
  let selected = -1;    // -1 until there is a best day to show
  let hovered = -1;
  const answers = new Map();
  let running = null;

  const settings = () => ({
    power: +$("power").value,
    duration: +$("duration").value,
    efficiency: +$("efficiency").value / 100,
    known: $("mode-known").checked,
  });
  const current = () => (settings().known ? result.known : result.blind);

  // ---- Data --------------------------------------------------------------

  // Clock time at which a period starts. On the two days when clocks change,
  // it is not the time elapsed since midnight.
  function clockTime(elapsed, dayHours) {
    if (dayHours === 23 && elapsed >= 2) return elapsed + 1;
    if (dayHours === 25 && elapsed >= 3) return elapsed - 1;
    return elapsed;
  }

  function readDays(prices) {
    let t = 0;
    return prices.map((list, d) => {
      const hours = list.length < 30 ? 1 : 0.25;
      const date = new Date(2025, 0, 1 + d);
      return {
        date,
        month: date.getMonth(),
        periods: list.map((price, i) =>
          ({ t: t++, price, hours, clock: clockTime(i * hours, list.length * hours) })),
      };
    });
  }

  const dayName = (d, options = { weekday: "long", day: "numeric", month: "long" }) =>
    days[d].date.toLocaleDateString("es-ES", options);
  const hourName = (clock) =>
    `${String(Math.floor(clock)).padStart(2, "0")}:${String(Math.round((clock % 1) * 60)).padStart(2, "0")}`;

  // Money of each day for a 1 MW battery.
  const dailyMoney = (run) =>
    days.map((day) => day.periods.reduce((sum, p) => sum - run.energy[p.t] * p.price, 0));
  const total = (list) => list.reduce((a, b) => a + b, 0);

  // ---- Engine ------------------------------------------------------------

  const worker = new Worker("worker.js");

  function fail(error) {
    console.error(error);
    $("profit").textContent = "Error";
    $("profit-note").textContent = "No se ha podido hacer el cálculo. Prueba a recargar la página.";
  }

  function solve() {
    const { duration, efficiency } = settings();
    const key = `${duration}/${efficiency}`;
    if (answers.has(key)) {
      result = answers.get(key);
      document.querySelectorAll(".busy").forEach((node) => node.classList.remove("busy"));
      render();
      return;
    }
    for (const id of ["profit", "heat", "figures", "day-chart", "bars"]) $(id).classList.add("busy");
    // Only one job at a time: when it ends, solve() looks at the sliders again.
    if (running) return;
    running = key;
    worker.postMessage({ key, duration, efficiency });
  }

  worker.onmessage = ({ data }) => {
    running = null;
    if (data.error) return fail(data.error);
    data.dailyKnown = dailyMoney(data.known);
    data.dailyBlind = dailyMoney(data.blind);
    answers.set(data.key, data);
    solve();
  };
  worker.onerror = (event) => fail(event.message);

  // ---- Drawing -----------------------------------------------------------

  const colour = (name) => {
    const probe = element("i");
    probe.style.color = `var(${name})`;
    document.body.append(probe);
    const parts = getComputedStyle(probe).color.match(/[\d.]+/g).map(Number);
    probe.remove();
    return parts.slice(0, 3);
  };
  const mix = (a, b, w) => a.map((x, i) => x + (b[i] - x) * w);
  const PRICE_TOP = 160;
  const priceRamp = () => [colour("--tint"), colour("--buy"), colour("--ink")];
  const priceColour = ([low, middle, high], price) => {
    const w = Math.min(1, Math.max(0, price / PRICE_TOP));
    return w < 0.6 ? mix(low, middle, w / 0.6) : mix(middle, high, (w - 0.6) / 0.4);
  };

  function drawMap() {
    const context = $("heat").getContext("2d");
    const image = context.createImageData(days.length, 96);
    const showPrice = $("view-price").checked;
    if (!showPrice && !result) return;
    const ramp = priceRamp();
    const idle = colour("--idle"), buy = colour("--buy"), sell = colour("--sell");
    const paint = (d, clock, hours, rgb) => {
      for (let row = clock * 4; row < (clock + hours) * 4; ++row)
        image.data.set([...rgb, 255], (row * days.length + d) * 4);
    };
    days.forEach((day, d) => {
      for (const p of day.periods) {
        if (showPrice) {
          paint(d, p.clock, p.hours, priceColour(ramp, p.price));
        } else {
          const energy = current().energy[p.t];
          const share = Math.min(1, Math.abs(energy) / p.hours);
          paint(d, p.clock, p.hours,
                share < 0.01 ? idle : mix(idle, energy > 0 ? buy : sell, 0.35 + 0.65 * share));
        }
      }
    });
    context.putImageData(image, 0, 0);

    const legend = $("map-legend");
    legend.replaceChildren();
    if (showPrice) {
      const bar = element("i", undefined, "ramp");
      const stops = [0, 0.2, 0.4, 0.6, 0.8, 1].map((w) =>
        `rgb(${priceColour(ramp, w * PRICE_TOP).map(Math.round)})`);
      bar.style.background = `linear-gradient(90deg, ${stops})`;
      const item = element("span", "0 €/MWh o menos");
      item.append(bar, `${PRICE_TOP} o más`);
      legend.append(item);
    } else {
      for (const [name, text] of [["buy", "Compra"], ["sell", "Vende"], ["idle", "Espera"]]) {
        const item = element("span");
        item.append(element("i", undefined, name), text);
        legend.append(item);
      }
    }
  }

  function drawFigures() {
    const { power, duration } = settings();
    const run = current();
    let bought = 0, sold = 0, paid = 0, earned = 0;
    for (const day of days)
      for (const p of day.periods) {
        const energy = run.energy[p.t];
        if (energy > 0) { bought += energy; paid += energy * p.price; }
        else { sold -= energy; earned -= energy * p.price; }
      }
    const items = [
      ["precio medio al que compra", number(paid / bought, 1) + " €/MWh"],
      ["precio medio al que vende", number(earned / sold, 1) + " €/MWh"],
      ["veces que se llena y se vacía entera", number(sold / duration)],
      ["ganancia por cada MWh de capacidad", money((earned - paid) / duration)],
    ];
    $("figures").replaceChildren(...items.map(([label, value]) => {
      const box = element("div");
      box.append(element("dt", label), element("dd", value));
      return box;
    }));
    $("year-title").textContent = `Compra a ${number(paid / bought)} y vende a ${number(earned / sold)} €/MWh de media`;
    $("profit").textContent = rounded((earned - paid) * power);
    $("result-label").textContent = settings().known
      ? "Como máximo, en 2025" : "Sin conocer los precios, en 2025";
    $("profit-note").textContent =
      `con ${number(power)} MW y ${number(power * duration)} MWh de capacidad`;
  }

  const svg = (tag, attributes, text) => {
    const node = document.createElementNS(SVG, tag);
    for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
    if (text !== undefined) node.textContent = text;
    return node;
  };

  let dayScale = null;

  function drawDay() {
    if (!result) return;
    const { power, duration, known } = settings();
    const run = current();
    const day = days[selected];
    const chart = $("day-chart");
    const width = chart.clientWidth, height = 400;
    const left = 44, right = 8, top = 30, priceBottom = 236, chargeTop = 292, chargeBottom = 372;
    chart.setAttribute("viewBox", `0 0 ${width} ${height}`);

    const prices = day.periods.map((p) => p.price);
    const step = [5, 10, 20, 25, 50, 100].find((s) =>
      (Math.max(...prices, 0) - Math.min(...prices, 0)) / s <= 5) || 100;
    const low = Math.floor(Math.min(...prices, 0) / step) * step;
    const high = Math.max(step, Math.ceil(Math.max(...prices, 0) / step) * step);
    const count = day.periods.length;
    const x = (i) => left + (width - left - right) * i / count;
    const y = (price) => priceBottom - (priceBottom - top) * (price - low) / (high - low);
    const charge = (value) => chargeBottom - (chargeBottom - chargeTop) * value / duration;

    const nodes = [svg("text", { x: 0, y: 14, class: "name" }, "Precio (€/MWh)"),
                   svg("text", { x: 0, y: chargeTop - 14, class: "name" }, "Carga (MWh)")];
    for (let price = low; price <= high; price += step)
      nodes.push(svg("line", { x1: left, x2: width - right, y1: y(price), y2: y(price), stroke: "var(--line)" }),
                 svg("text", { x: left - 8, y: y(price) + 4, "text-anchor": "end" }, number(price)));

    const gap = count > 30 ? 1 : 2;
    day.periods.forEach((p, i) => {
      const energy = run.energy[p.t];
      const fill = Math.abs(energy) < 1e-6 ? "--idle" : energy > 0 ? "--buy" : "--sell";
      const from = y(Math.max(p.price, 0)), size = Math.max(2, Math.abs(y(p.price) - y(0)));
      nodes.push(svg("rect", { x: x(i) + gap / 2, width: Math.max(1, x(i + 1) - x(i) - gap), y: from,
                               height: size, fill: `var(${fill})`, opacity: hovered < 0 || hovered === i ? 1 : 0.5 }));
    });
    nodes.push(svg("line", { x1: left, x2: width - right, y1: y(0), y2: y(0), stroke: "var(--soft)" }));

    const first = day.periods[0].t;
    const points = Array.from({ length: count + 1 }, (_, i) => `${x(i)},${charge(run.charge[first + i])}`);
    nodes.push(
      svg("line", { x1: left, x2: width - right, y1: chargeBottom, y2: chargeBottom, stroke: "var(--soft)" }),
      svg("line", { x1: left, x2: width - right, y1: chargeTop, y2: chargeTop, stroke: "var(--line)" }),
      svg("text", { x: left - 8, y: chargeTop + 4, "text-anchor": "end" }, number(power * duration)),
      svg("text", { x: left - 8, y: chargeBottom + 4, "text-anchor": "end" }, "0"),
      svg("polygon", { points: `${x(0)},${chargeBottom} ${points.join(" ")} ${x(count)},${chargeBottom}`, fill: "var(--ink)", opacity: 0.12 }),
      svg("polyline", { points: points.join(" "), fill: "none", stroke: "var(--ink)", "stroke-width": 2, "stroke-linejoin": "round" }));

    const every = width < 560 ? 6 : 3;
    day.periods.forEach((p, i) => {
      if (p.clock % every === 0)
        nodes.push(svg("text", { x: x(i), y: height - 8, "text-anchor": i ? "middle" : "start" }, `${p.clock} h`));
    });
    if (hovered >= 0) {
      const middle = (x(hovered) + x(hovered + 1)) / 2;
      nodes.push(svg("line", { x1: middle, x2: middle, y1: chargeTop, y2: chargeBottom, stroke: "var(--soft)" }));
    }
    chart.replaceChildren(...nodes);
    dayScale = { left, right, width, count };

    if (hovered >= 0) return;
    const gain = (known ? result.dailyKnown : result.dailyBlind)[selected] * power;
    const title = dayName(selected);
    $("day-title").textContent = title[0].toUpperCase() + title.slice(1);
    const traded = day.periods.some((p) => Math.abs(run.energy[p.t]) > 1e-6);
    $("day-summary").textContent = !traded ? "Ese día la batería no hace nada."
      : gain >= 0 ? `Ese día gana ${money(gain)}.`
      : `Ese día sale a ${money(gain)}: ${run.charge[first + count] > run.charge[first] + 1e-6
          ? "compra energía que venderá más adelante." : "las previsiones fallaron."}`;
    $("date").value = `2025-${String(day.month + 1).padStart(2, "0")}-${String(day.date.getDate()).padStart(2, "0")}`;
    $("prev").disabled = selected === 0;
    $("next").disabled = selected === days.length - 1;
    $("marker").style.left = `${(selected + 0.5) / days.length * 100}%`;
    $("day-table").replaceChildren(...day.periods.map((p) => {
      const row = element("tr");
      const energy = run.energy[p.t] * power;
      const action = Math.abs(energy) < 1e-6 ? "espera" : `${energy > 0 ? "compra" : "vende"} ${number(Math.abs(energy), 2)}`;
      for (const text of [hourName(p.clock), number(p.price, 2), action, number(run.charge[p.t + 1] * power, 2)])
        row.append(element("td", text));
      return row;
    }));
  }

  const monthly = (daily) => {
    const sums = Array(12).fill(0);
    daily.forEach((value, d) => { sums[days[d].month] += value * settings().power; });
    return sums;
  };

  function drawMonths() {
    const known = monthly(result.dailyKnown), blind = monthly(result.dailyBlind);
    const top = Math.max(...known, ...blind);
    $("bars").replaceChildren(...MONTHS.map((name, m) => {
      const column = element("div"), pair = element("div", undefined, "pair");
      for (const [value, className] of [[known[m], "known"], [blind[m], "unknown"]]) {
        const bar = element("i", undefined, className);
        bar.style.height = `${Math.max(0, value) / top * 100}%`;
        pair.append(bar);
      }
      column.append(pair, element("span", name.slice(0, 3)));
      column.dataset.tip = `${name[0].toUpperCase() + name.slice(1)}\nConociéndolos: ${money(known[m])}\nSin conocerlos: ${money(blind[m])}`;
      return column;
    }));
    $("month-table").replaceChildren(...MONTHS.map((name, m) => {
      const row = element("tr");
      for (const text of [name, number(known[m]), number(blind[m])]) row.append(element("td", text));
      return row;
    }));
    const { power } = settings();
    const most = total(result.dailyKnown), least = total(result.dailyBlind);
    $("gap-title").textContent =
      `Sin conocer los precios ganaría ${rounded(least * power)}, el ${number(least / most * 100)} % del máximo`;
  }

  function drawControls() {
    const { power, duration, efficiency } = settings();
    $("power-out").textContent = `${power} MW`;
    $("duration-out").textContent = `${duration} h`;
    $("efficiency-out").textContent = `${number(efficiency * 100)} %`;
    $("rule").textContent = `Parte de la energía se pierde al guardarla. Si se recupera el ${number(efficiency * 100)} %, ` +
      `comprar a 50 €/MWh solo compensa si después vende por encima de ${number(50 / efficiency, 1)} €/MWh.`;
  }

  function bestDay(sign) {
    const daily = settings().known ? result.dailyKnown : result.dailyBlind;
    return daily.reduce((best, value, d) => (sign * value > sign * daily[best] ? d : best), 0);
  }

  function render() {
    if (selected < 0) selected = bestDay(1);
    drawControls();
    drawMap();
    drawFigures();
    drawDay();
    drawMonths();
  }

  // ---- Events ------------------------------------------------------------

  const tip = $("tip");
  function showTip(text, x, y) {
    tip.textContent = text;
    tip.hidden = false;
    const box = tip.getBoundingClientRect();
    tip.style.left = `${Math.max(8, Math.min(innerWidth - box.width - 8, x + 14))}px`;
    tip.style.top = `${y - box.height - 14 > 8 ? y - box.height - 14 : y + 18}px`;
  }
  const hideTip = () => { tip.hidden = true; };

  function select(d) {
    if (!result) return;
    selected = Math.max(0, Math.min(days.length - 1, d));
    hovered = -1;
    drawDay();
  }

  function describe(d, p) {
    const { power } = settings();
    const run = current();
    const energy = run.energy[p.t] * power;
    const action = Math.abs(energy) < 1e-6 ? "Espera"
      : `${energy > 0 ? "Compra" : "Vende"} ${number(Math.abs(energy), 2)} MWh`;
    return `${number(p.price, 2)} €/MWh\n${action}\nCarga al final: ${number(run.charge[p.t + 1] * power, 2)} MWh\n` +
      `${dayName(d, { day: "numeric", month: "long" })}, ${hourName(p.clock)}`;
  }

  function mapCell(event) {
    const box = $("heat").getBoundingClientRect();
    const d = Math.floor((event.clientX - box.left) / box.width * days.length);
    const clock = (event.clientY - box.top) / box.height * 24;
    const day = days[Math.max(0, Math.min(days.length - 1, d))];
    return { d: days.indexOf(day), p: day.periods.findLast((q) => q.clock <= clock) || day.periods[0] };
  }

  function hover(i, x, y) {
    if (!result) return;
    hovered = i;
    drawDay();
    if (i < 0) return hideTip();
    showTip(describe(selected, days[selected].periods[i]), x, y);
  }

  function listen() {
    for (const id of ["power", "duration", "efficiency"])
      $(id).addEventListener("input", () => { drawControls(); solve(); });
    for (const id of ["mode-known", "mode-blind"])
      $(id).addEventListener("change", () => { if (result) render(); });
    for (const id of ["view-action", "view-price"]) $(id).addEventListener("change", drawMap);

    const plot = $("heat");
    plot.addEventListener("pointermove", (event) => {
      if (!result) return;
      const { d, p } = mapCell(event);
      showTip(describe(d, p), event.clientX, event.clientY);
    });
    plot.addEventListener("pointerleave", hideTip);
    plot.addEventListener("click", (event) => select(mapCell(event).d));

    $("prev").addEventListener("click", () => select(selected - 1));
    $("next").addEventListener("click", () => select(selected + 1));
    $("best").addEventListener("click", () => { if (result) select(bestDay(1)); });
    $("worst").addEventListener("click", () => { if (result) select(bestDay(-1)); });
    $("date").addEventListener("change", () => {
      const [year, month, day] = $("date").value.split("-").map(Number);
      const d = days.findIndex((x) => x.month === month - 1 && x.date.getDate() === day);
      if (year === 2025 && d >= 0) select(d);
    });

    const chart = $("day-chart");
    chart.addEventListener("pointermove", (event) => {
      if (!dayScale) return;
      const { left, right, width, count } = dayScale;
      const i = Math.floor((event.clientX - chart.getBoundingClientRect().left - left) / (width - left - right) * count);
      hover(i >= 0 && i < count ? i : -1, event.clientX, event.clientY);
    });
    chart.addEventListener("pointerleave", () => hover(-1));
    chart.addEventListener("blur", () => hover(-1));
    chart.addEventListener("keydown", (event) => {
      const move = { ArrowLeft: -1, ArrowRight: 1 }[event.key];
      if (!move || !dayScale) return;
      event.preventDefault();
      const i = Math.max(0, Math.min(dayScale.count - 1, hovered + move));
      const box = chart.getBoundingClientRect();
      hover(i, box.left + dayScale.left + (dayScale.width - dayScale.left) * i / dayScale.count, box.top + 60);
    });

    $("bars").addEventListener("pointermove", (event) => {
      const column = event.target.closest("[data-tip]");
      if (column) showTip(column.dataset.tip, event.clientX, event.clientY); else hideTip();
    });
    $("bars").addEventListener("pointerleave", hideTip);
    addEventListener("scroll", hideTip, { passive: true });

    const resized = new ResizeObserver(() => { if (selected >= 0) drawDay(); });
    resized.observe(chart);
    const repaint = () => { if (days.length) drawMap(); };
    matchMedia("(prefers-color-scheme: dark)").addEventListener("change", repaint);
    const themed = new MutationObserver(repaint);
    themed.observe(root, { attributes: true, attributeFilter: ["data-theme"] });
  }

  async function start() {
    drawControls();
    const answer = await fetch("prices-2025.json");
    if (!answer.ok) throw new Error(`prices: ${answer.status}`);
    const prices = (await answer.json()).days;
    days = readDays(prices);
    $("map-months").replaceChildren(...MONTHS.map((name, m) => {
      const label = element("span", name.slice(0, innerWidth < 520 ? 1 : 3));
      label.style.left = `${days.findIndex((day) => day.month === m) / days.length * 100}%`;
      return label;
    }));
    listen();
    worker.postMessage({ days: prices });
    solve();
  }

  start().catch(fail);
}
