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

// Clock time at which a period starts. On the two days when clocks change,
// it is not the time elapsed since midnight.
function clockTime(elapsed, dayHours) {
  if (dayHours === 23 && elapsed >= 2) return elapsed + 1;
  if (dayHours === 25 && elapsed >= 3) return elapsed - 1;
  return elapsed;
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
