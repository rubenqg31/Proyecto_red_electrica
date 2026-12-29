// Runs the C++ engine away from the page, so that the page never freezes.
//
// The engine always plans a 1 MW battery. A battery with twice the power and
// twice the capacity makes exactly twice the money, so the page only scales.
importScripts("engine.js?v=202612292122");

// Prices of each year, already copied to the memory of the engine.
const years = new Map();
let engineReady;

async function load(days) {
  engineReady ??= createEngine();
  const engine = await engineReady;
  const price = days.flat();
  const hours = days.flatMap((day) => day.map(() => (day.length < 30 ? 1 : 0.25)));
  const count = price.length;
  const copy = (values, bytes, heap) => {
    const pointer = engine._malloc(values.length * bytes);
    // Read the heap after malloc: growing the memory replaces it.
    engine[heap].set(values, pointer / bytes);
    return pointer;
  };
  return {
    engine,
    count,
    days: days.length,
    price: copy(price, 8, "HEAPF64"),
    hours: copy(hours, 8, "HEAPF64"),
    lengths: copy(days.map((day) => day.length), 4, "HEAP32"),
    charge: engine._malloc((count + 1) * 8),
    energy: engine._malloc(count * 8),
  };
}

function plan(m, duration, efficiency, known) {
  // One day at a time needs a coarser grid than a whole year to be as exact.
  const nodes = !known ? 81 : duration < 3 ? 101 : 201;
  const ok = m.engine._plan_battery(m.price, m.hours, m.lengths, m.days, 1, duration, efficiency,
                                    known ? 1 : 0, nodes, m.charge, m.energy);
  if (!ok) throw new Error("the engine rejected the input");
  const read = (pointer, length) => m.engine.HEAPF64.slice(pointer / 8, pointer / 8 + length);
  return { charge: read(m.charge, m.count + 1), energy: read(m.energy, m.count) };
}

onmessage = async ({ data }) => {
  try {
    if (data.days) {
      years.set(data.year, load(data.days));
      await years.get(data.year);
      return;
    }
    const memory = await years.get(data.year);
    const known = plan(memory, data.duration, data.efficiency, true);
    const blind = plan(memory, data.duration, data.efficiency, false);
    postMessage({ key: data.key, known, blind });
  } catch (error) {
    postMessage({ key: data.key, error: String(error) });
  }
};
