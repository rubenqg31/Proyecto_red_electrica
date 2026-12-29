"use strict";
{
  // ---- Average day of prices ---------------------------------------------

  let averages = [];

  headerDay.show = function () {
    const h = this.at, price = averages[h];
    if (price === undefined) return;
    drawPrices(h);
    $("now").textContent = `${hourName(h)} · ${number(price)} €/MWh`;
  };

  function drawPrices(at) {
    const chart = $("price-chart");
    const width = chart.clientWidth, height = 290, top = 40, bottom = 250;
    chart.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const slot = width / 24, highest = Math.max(...averages);
    const y = (price) => bottom - (bottom - top) * price / highest;
    const cheap = averages.indexOf(Math.min(...averages)), dear = averages.indexOf(highest);
    const nodes = averages.map((price, h) =>
      svg("rect", { x: h * slot + 1, width: slot - 2, y: y(price), height: Math.max(1, bottom - y(price)), rx: 2,
                    fill: "#141413", opacity: h === at ? 1 : 0.28 }));
    for (const h of [cheap, dear])
      nodes.push(svg("text", { x: Math.min(width - 24, Math.max(24, (h + 0.5) * slot)), y: y(averages[h]) - 10,
                               class: "name", "text-anchor": "middle" }, `${number(averages[h])} €`));
    for (let h = 0; h <= 24; h += 6)
      nodes.push(svg("text", { x: h * slot, y: height - 14, "text-anchor": h === 24 ? "end" : h ? "middle" : "start" }, `${h} h`));
    chart.replaceChildren(...nodes);
  }

  async function loadPrices() {
    const answer = await fetch("prices-2026.json");
    if (!answer.ok) throw new Error(`prices: ${answer.status}`);
    const sums = Array(24).fill(0), hours = Array(24).fill(0);
    for (const day of (await answer.json()).days) {
      const perHour = day.length > 25 ? 4 : 1;
      day.forEach((price, i) => {
        const h = clockTime(Math.floor(i / perHour), day.length / perHour);
        sums[h] += price;
        hours[h] += 1;
      });
    }
    averages = sums.map((sum, h) => sum / hours[h]);
    const low = Math.min(...averages), high = Math.max(...averages);
    const cheap = averages.indexOf(low), dear = averages.indexOf(high);
    $("gap-title").textContent = `A las ${cheap} h, ${number(low)} €. A las ${dear} h, ${number(high)} €`;
    $("gap-text").textContent = `Es lo que costó de media cada MWh en el mercado en 2026. La misma energía valía ${number(high / low)} veces más por la noche que a mediodía. ` +
      "Quien puede guardarla compra en las horas baratas y la usa, o la vende, en las caras.";
    headerDay.at = cheap;
    headerDay.play(averages);
  }

  // ---- How the market sets the price -------------------------------------

  // Round figures, only to explain the mechanism: GW offered and EUR/MWh asked.
  const PLANTS = [["Sol", 5], ["Viento", 10], ["Nuclear", 20], ["Agua", 70], ["Gas", 110]];
  const MOMENTS = {
    noon: { offered: [18, 9, 6, 6, 14], needed: 31,
            text: "Hay mucho sol y casi no hace falta encender nada más. La última central que entra es barata, así que toda la luz de esa hora es barata." },
    night: { offered: [0, 9, 6, 6, 14], needed: 33,
             text: "Ya no hay sol y en las casas se gasta más. Hay que encender las centrales de gas, que son caras, y su precio lo cobran todas." },
  };

  const merit = $("merit");
  const bars = PLANTS.map(() => svg("rect", { rx: 2 }));
  const marks = svg("g", {});
  merit.append(...bars, marks);

  function drawMerit() {
    const { offered, needed, text } = MOMENTS[document.querySelector("[name=moment]:checked").value];
    const width = merit.clientWidth, narrow = width < 560, height = 360, left = 4, top = 64, bottom = 290;
    merit.setAttribute("viewBox", `0 0 ${width} ${height}`);
    const x = (power) => left + (width - 2 * left) * power / 54;
    const y = (price) => bottom - (bottom - top) * price / 120;
    const nodes = [svg("line", { x1: 0, x2: width, y1: bottom, y2: bottom, stroke: "var(--ink)" })];
    let from = 0, last = 0;
    PLANTS.forEach(([name, price], i) => {
      const to = from + offered[i], used = from < needed;
      if (used && offered[i]) last = i;
      for (const [key, value] of Object.entries({
        x: x(from), width: Math.max(0, x(to) - x(from) - 2), y: y(price), height: bottom - y(price),
        fill: used ? "var(--buy)" : "var(--idle)" })) bars[i].setAttribute(key, value);
      if (offered[i]) nodes.push(svg("text", { x: (x(from) + x(to)) / 2, y: bottom + (narrow && i % 2 ? 36 : 20), "text-anchor": "middle", class: "name" }, name));
      from = to;
    });
    const price = PLANTS[last][1], end = x(needed);
    nodes.push(
      svg("line", { x1: 0, x2: end, y1: y(price), y2: y(price), stroke: "var(--ink)", "stroke-width": 2, "stroke-dasharray": "5 5" }),
      svg("text", { x: 0, y: y(price) - 10, class: "name" }, `Precio para todas: ${price} €/MWh`),
      svg("line", { x1: end, x2: end, y1: 30, y2: bottom, stroke: "var(--ink)", "stroke-width": 2 }),
      svg("text", { x: end, y: 20, "text-anchor": "middle", class: "name" }, "Lo que hace falta"),
      svg("text", { x: 0, y: height - 8 }, "De la más barata a la más cara →"));
    marks.replaceChildren(...nodes);
    $("merit-text").textContent = text;
  }

  for (const input of document.querySelectorAll("[name=moment]")) input.addEventListener("change", drawMerit);
  const resized = new ResizeObserver(() => { drawMerit(); headerDay.show(); });
  resized.observe(merit);
  loadPrices().catch((error) => {
    console.error(error);
    $("now").textContent = "No se han podido cargar los precios. Prueba a recargar la página.";
  });
}
