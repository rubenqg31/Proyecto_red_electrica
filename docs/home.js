"use strict";
{
  const value = (id) => +$(id).value;
  const SLIDERS = {
    load: (x) => `${number(x)} kWh`,
    panels: (x) => `${number(x, 1)} kW`,
    capacity: (x) => `${x} kWh`,
    price: (x) => money(x),
    efficiency: (x) => `${x} %`,
    life: (x) => `${x} años`,
  };
  const SIZES = [2, 5, 10, 15, 20];
  const SEASONS = { all: () => true, winter: (m) => m === 11 || m < 2, summer: (m) => m > 4 && m < 8 };
  // Tolls and charges of the 2.0TD tariff, EUR/kWh before taxes: peak, flat and
  // valley. 2026: CNMC and Orden TED/1524/2025. 2025: from their yearly change.
  const TOLLS = { 2025: [0.092537, 0.028201, 0.002994], 2026: [0.097553, 0.029267, 0.003292] };
  // Fixed national holidays, month-day, which count as weekends.
  const HOLIDAYS = new Set(["1-1", "1-6", "5-1", "8-15", "10-12", "11-1", "12-6", "12-8", "12-25"]);

  let data = null;     // of the year and city on screen
  let result = null;
  let averages = [];
  let hovered = -1;
  let running = null;
  let pending = null;  // what the engine is working on
  let priceChosen = false;
  const files = new Map();
  const answers = new Map();

  // ---- Data --------------------------------------------------------------

  function load(name) {
    if (!files.has(name))
      files.set(name, fetch(name).then((answer) => {
        if (!answer.ok) throw new Error(`${name}: ${answer.status}`);
        return answer.json();
      }).catch((error) => { files.delete(name); throw error; }));
    return files.get(name);
  }

  function toll(date, hour) {
    const free = date.getDay() % 6 === 0 || HOLIDAYS.has(`${date.getMonth() + 1}-${date.getDate()}`);
    const [peak, flat, valley] = TOLLS[date.getFullYear()];
    if (free || hour < 8) return valley;
    return (hour >= 10 && hour < 14) || (hour >= 18 && hour < 22) ? peak : flat;
  }

  // Joins the four sources hour by hour, for the days that all of them have.
  function join(year, household, market, profile, sun) {
    const joined = { year, clock: [], month: [], buy: [], sell: [], toll: [], load: [], solar: [] };
    joined.days = Math.min(household.length, market.length, profile.length, sun.length);
    for (let d = 0; d < joined.days; ++d) {
      const date = new Date(year, 0, 1 + d), factor = taxes(date), hours = household[d].length;
      const parts = market[d].length / hours;
      if (![1, 4].includes(parts) || profile[d].length !== hours || sun[d].length !== hours)
        throw new Error(`the sources disagree on day ${d}`);
      for (let i = 0; i < hours; ++i) {
        const quarter = market[d].slice(i * parts, (i + 1) * parts);
        const clock = clockTime(i, hours);
        joined.clock.push(clock);
        joined.month.push(date.getMonth());
        joined.buy.push(household[d][i] / 1000 * factor);
        joined.sell.push(quarter.reduce((a, b) => a + b, 0) / parts / 1000 * factor);
        joined.toll.push(toll(date, clock) * factor);
        joined.load.push(profile[d][i] / 1e6);  // kWh for each kWh a year
        joined.solar.push(sun[d][i] / 1000);    // kWh for each kWp
      }
      joined.last = date;
    }
    return joined;
  }

  function showBusy() {
    for (const id of ["answer", "answer-note", "home-chart", "costs", "sizes"]) $(id).classList.add("busy");
  }

  async function loadData() {
    const year = value("year"), city = $("city").value;
    showBusy();
    const [household, market, profile, sun] = await Promise.all(
      [`pvpc-${year}.json`, `prices-${year}.json`, `load-${year}.json`, `solar-${city}.json`].map(load));
    if (value("year") !== year || $("city").value !== city) return;
    data = join(year, household.days, market.days, profile.days, sun.years[year]);
    data.city = city;
    $("data-range").textContent = `Precios del 1 de enero al ${
      data.last.toLocaleDateString("es-ES", { day: "numeric", month: "long" })} de ${year}.`;
    $("sun-note").textContent = year === 2026
      ? "Los últimos meses de 2026 aún no están publicados: usamos el sol de esos meses de 2025." : "";
    solve();
  }

  // ---- Engine ------------------------------------------------------------

  const worker = new Worker("home-worker.js?v=202612292122");

  function fail(error) {
    console.error(error);
    $("answer").textContent = "Error";
    $("answer-note").textContent = "No se ha podido hacer el cálculo. Prueba a recargar la página.";
  }

  function solve() {
    if (!data) return;
    const input = { load: value("load"), panels: value("panels"), capacity: value("capacity"),
                    efficiency: value("efficiency") / 100 };
    const key = JSON.stringify([data.year, data.city, input]);
    if (answers.has(key)) {
      result = answers.get(key);
      document.querySelectorAll(".busy").forEach((node) => node.classList.remove("busy"));
      render();
      return;
    }
    showBusy();
    if (running) return;
    running = key;
    const used = data.load.map((x) => x * input.load), made = data.solar.map((x) => x * input.panels);
    // The bill cannot cover more than a month, so there is one for each.
    worker.postMessage({ key, prices: [...data.buy, ...data.sell, ...data.toll], energy: [...used, ...made],
                         bill: data.month, efficiency: input.efficiency, capacity: input.capacity, sizes: SIZES });
    pending = { used, made, buy: data.buy, clock: data.clock, month: data.month, days: data.days, ...input };
  }


  worker.onmessage = ({ data: message }) => {
    running = null;
    if (message.error) return fail(message.error);
    answers.set(message.key, { ...pending, ...message.result });
    solve();
  };
  worker.onerror = (event) => fail(event.message);

  // ---- Drawing -----------------------------------------------------------

  const yearly = (total) => total * 365 / result.days;
  const cents = (x) => number(x, 2);

  // Where the energy of the home comes from, in the average day of a season.
  function hourlyAverages() {
    const wanted = SEASONS[document.querySelector("[name=season]:checked").value];
    const hours = Array.from({ length: 24 }, () => ({ count: 0, made: 0, panels: 0, battery: 0, grid: 0, charge: 0 }));
    result.clock.forEach((h, t) => {
      if (!wanted(result.month[t])) return;
      const hour = hours[h], used = result.used[t], made = result.made[t];
      const direct = Math.min(used, made), bought = Math.max(0, result.grid[t]);
      hour.count += 1;
      hour.made += made;
      hour.panels += direct;
      hour.grid += bought;
      hour.battery += used - direct - bought;
      hour.charge += result.charge[t + 1];
    });
    return hours.map(({ count, ...sums }) =>
      Object.fromEntries(Object.entries(sums).map(([name, sum]) => [name, count ? sum / count : 0])));
  }

  function drawAnswer() {
    const saving = yearly(result.without - result.rule), price = value("price"), life = value("life");
    const limit = saving * life, years = price / saving;
    $("answer").textContent = limit >= price ? "Sí, compensa" : "No compensa";
    $("answer-note").textContent = saving < 1
      ? "La batería casi no ahorra nada: apenas te sobra luz que guardar."
      : `Ahorra ${money(saving)} al año y tarda ${years > 50 ? "más de 50" : number(years)} años en pagarse. ` +
        (limit >= price ? `Compensa hasta un precio de ${money(limit)}.` : `Compensaría por menos de ${money(limit)}.`);
  }

  const PARTS = [["panels", "var(--sell)"], ["battery", "var(--buy)"], ["grid", "var(--idle)"]];

  function drawDay() {
    const chart = $("home-chart");
    const width = chart.clientWidth, height = 490, left = 44, right = 4, topAt = 34, bottom = 450;
    chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const x = (h) => left + (width - left - right) * h / 24;
    const slot = x(1) - x(0), bar = Math.min(34, slot * 0.74);
    const highest = Math.max(...averages.map((a) => Math.max(a.made, a.panels + a.battery + a.grid)));
    const step = [0.1, 0.2, 0.5, 1, 2].find((s) => highest / s <= 5) || 5;
    const top = Math.ceil(highest / step) * step;
    const y = (energy) => bottom - (bottom - topAt) * energy / top;

    const nodes = [svg("text", { x: 0, y: 14, class: "name" }, "Energía de cada hora (kWh)")];
    for (let i = 0; i * step <= top + 1e-9; ++i)
      nodes.push(svg("line", { x1: left, x2: width - right, y1: y(i * step), y2: y(i * step), stroke: "var(--line)" }),
                 svg("text", { x: left - 8, y: y(i * step) + 4, "text-anchor": "end" }, number(i * step, step < 1 ? 1 : 0)));
    averages.forEach((a, h) => {
      let from = 0;
      for (const [part, fill] of PARTS) {
        const tall = y(from) - y(from + a[part]);
        if (tall > 0.5)
          nodes.push(svg("rect", { x: x(h) + (slot - bar) / 2, width: bar, y: y(from + a[part]), height: Math.max(0.5, tall - 2),
                                   fill, opacity: hovered < 0 || hovered === h ? 1 : 0.45 }));
        from += a[part];
      }
    });
    const points = averages.map((a, h) => `${x(h + 0.5)},${y(a.made)}`).join(" ");
    nodes.push(svg("polyline", { points, fill: "none", stroke: "var(--ink)", "stroke-width": 2, "stroke-linejoin": "round" }));
    const best = averages.reduce((b, a, h) => (a.made > averages[b].made ? h : b), 0);
    nodes.push(svg("text", { x: x(best + 0.5), y: y(averages[best].made) - 8, class: "name", "text-anchor": "middle" }, "Producen las placas"));
    for (let h = 0; h <= 24; h += width < 560 ? 6 : 3)
      nodes.push(svg("text", { x: x(h), y: height - 12, "text-anchor": h === 24 ? "end" : h ? "middle" : "start" }, `${h} h`));
    chart.replaceChildren(...nodes);
  }

  function drawDayText() {
    const sum = (part) => averages.reduce((total, a) => total + a[part], 0);
    const used = sum("panels") + sum("battery") + sum("grid");
    const share = (part) => `${number(sum(part) / used * 100)} %`;
    $("day-title").textContent = `La batería cubre el ${share("battery")} de lo que gastas`;
    $("day-text").textContent = `Un día medio. Las placas cubren directamente el ${share("panels")} y el ${share("grid")} restante viene de la red. ` +
      "Lo que queda entre la línea y las barras a mediodía es la luz que sobra: carga la batería y el resto se vierte a la red.";
    $("home-table").replaceChildren(...averages.map((a, h) => {
      const row = element("tr");
      for (const text of [`${h} a ${h + 1} h`, cents(a.made), cents(a.panels), cents(a.battery), cents(a.grid)])
        row.append(element("td", text));
      return row;
    }));
  }

  function drawBars(node, rows) {
    const top = Math.max(1e-9, ...rows.map(([, amount]) => amount));
    $(node).replaceChildren(...rows.map(([label, amount, className]) => {
      const row = element("div", undefined, className), bar = element("i");
      bar.style.width = `${Math.max(0, amount) / top * 100}%`;
      row.append(element("span", label), element("strong", money(amount)), bar);
      return row;
    }));
  }

  function drawCosts() {
    const nothing = result.used.reduce((sum, used, t) => sum + used * result.buy[t], 0);
    const saving = yearly(result.without - result.rule), more = yearly(result.rule - result.plan);
    drawBars("costs", [
      ["Sin placas ni batería", yearly(nothing), ""],
      ["Con placas", yearly(result.without), ""],
      [`Con placas y una batería de ${result.capacity} kWh`, yearly(result.rule), "mine"],
      ["Con esa batería, si conociera el futuro", yearly(result.plan), ""],
    ]);
    $("cost-title").textContent = `Las placas te ahorran ${money(yearly(nothing - result.without))} al año. La batería, ${money(saving)} más`;
    $("cost-text").textContent = `Es la energía de la factura, con impuestos. Una batería que supiera los precios, el sol y tu consumo ` +
      `ahorraría ${money(more)} más, por ejemplo cargando de la red en las horas baratas. Una batería real se queda entre las dos.`;
  }

  function drawSizes() {
    const life = value("life");
    drawBars("sizes", SIZES.map((size, i) => {
      const saving = yearly(result.savings[i]);
      return [`${size} kWh · ahorra ${money(saving)} al año`, saving * life, size === result.capacity ? "mine" : ""];
    }));
    $("size-text").textContent = `Es lo que ahorra cada batería en ${life} años. Si te piden más, no la recuperas. ` +
      "Doblar el tamaño no dobla el ahorro: la parte de más se llena pocos días.";
  }

  function render() {
    averages = hourlyAverages();
    drawAnswer();
    drawDay();
    drawDayText();
    drawCosts();
    drawSizes();
    headerDay.play(averages.map((a, h) => ({
      level: a.charge / result.capacity,
      text: `${hourName(h)} · placas ${number(a.made, 1)} kWh · casa ${number(a.panels + a.battery + a.grid, 1)} kWh · batería al ${number(a.charge / result.capacity * 100)} %`,
    })));
  }

  // ---- Events ------------------------------------------------------------

  function drawControls() {
    // A typical price for the size, until the person sets their own.
    if (!priceChosen) $("price").value = 1500 + 400 * value("capacity");
    for (const [id, text] of Object.entries(SLIDERS)) $(`${id}-out`).textContent = text(value(id));
  }

  function hover(h, px, py) {
    if (!averages.length) return;
    hovered = h;
    drawDay();
    if (h < 0) return hideTip();
    const a = averages[h];
    showTip(`De ${h} a ${h + 1} h\nProducen las placas: ${cents(a.made)} kWh\nLa casa usa ${cents(a.panels)} kWh de las placas, ${cents(a.battery)} de la batería y ${cents(a.grid)} de la red`, px, py);
  }

  $("price").addEventListener("input", () => { priceChosen = true; });
  for (const id of Object.keys(SLIDERS)) $(id).addEventListener("input", () => { drawControls(); solve(); });
  for (const id of ["year", "city"]) $(id).addEventListener("change", () => loadData().catch(fail));
  for (const input of document.querySelectorAll("[name=season]"))
    input.addEventListener("change", () => { if (result) render(); });

  const chart = $("home-chart");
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
  new ResizeObserver(() => { if (averages.length) drawDay(); }).observe(chart);
  addEventListener("scroll", hideTip, { passive: true });

  drawControls();
  loadData().catch(fail);
}
