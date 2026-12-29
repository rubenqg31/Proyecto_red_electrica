"use strict";
// Helpers shared by the pages.

const $ = (id) => document.getElementById(id);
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

const svg = (tag, attributes, text) => {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  if (text !== undefined) node.textContent = text;
  return node;
};

const hourName = (clock) =>
  `${String(Math.floor(clock)).padStart(2, "0")}:${String(Math.round((clock % 1) * 60)).padStart(2, "0")}`;

// Clock time at which a period starts. On the two days when clocks change,
// it is not the time elapsed since midnight.
function clockTime(elapsed, dayHours) {
  if (dayHours === 23 && elapsed >= 2) return elapsed + 1;
  if (dayHours === 25 && elapsed >= 3) return elapsed - 1;
  return elapsed;
}

// VAT and electricity tax. Both were cut from 22 March to 31 May 2026.
function taxes(date) {
  const cut = date >= new Date(2026, 2, 22) && date < new Date(2026, 5, 1);
  return cut ? 1.10 * 1.005 : 1.21 * 1.0511269632;
}

const tip = $("tip");
function showTip(text, x, y) {
  tip.textContent = text;
  tip.hidden = false;
  const box = tip.getBoundingClientRect();
  tip.style.left = `${Math.max(8, Math.min(innerWidth - box.width - 8, x + 14))}px`;
  tip.style.top = `${y - box.height - 14 > 8 ? y - box.height - 14 : y + 18}px`;
}
const hideTip = () => { tip.hidden = true; };

// Plays a day on the drawing of the header: each frame has a level from 0 to 1
// and a text. It starts paused for people who ask for less motion.
const headerDay = {
  frames: [],
  at: 0,
  paused: matchMedia("(prefers-reduced-motion: reduce)").matches,

  show() {
    const frame = this.frames[this.at];
    if (!frame) return;
    const level = $("level"), percent = Math.min(1, Math.max(0, frame.level)) * 100;
    level.style.width = level.parentNode.classList.contains("battery") ? `${percent}%` : "";
    level.style.setProperty("--empty", `${100 - percent}%`);
    $("now").textContent = frame.text;
  },

  play(frames) {
    this.frames = frames;
    this.at %= frames.length;
    this.show();
  },

  setPaused(paused) {
    this.paused = paused;
    $("play").textContent = paused ? "▶" : "❚❚";
    $("play").setAttribute("aria-label", paused ? "Reproducir la animación" : "Pausar la animación");
  },
};
headerDay.setPaused(headerDay.paused);
$("play").addEventListener("click", () => headerDay.setPaused(!headerDay.paused));
setInterval(() => {
  if (headerDay.paused || document.hidden || !headerDay.frames.length) return;
  headerDay.at = (headerDay.at + 1) % headerDay.frames.length;
  headerDay.show();
}, 600);
