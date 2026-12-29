// Runs the C++ engine for the solar home page, away from the page itself.
importScripts("engine.js?v=202612292122");

const ready = createEngine();
const NODES = 61;  // charges tried by the plan that knows the future

onmessage = async ({ data }) => {
  const { key, prices, energy, bill, efficiency, capacity, sizes } = data;
  try {
    const engine = await ready;
    const count = bill.length;
    const pointers = [3 * count * 8, 2 * count * 8, count * 4, 3 * 8, count * 8, (count + 1) * 8]
      .map((size) => engine._malloc(size));
    const [pricesAt, energyAt, billAt, costAt, gridAt, chargeAt] = pointers;
    engine.HEAPF64.set(prices, pricesAt / 8);
    engine.HEAPF64.set(energy, energyAt / 8);
    engine.HEAP32.set(bill, billAt / 4);
    const read = (pointer, length) => engine.HEAPF64.slice(pointer / 8, pointer / 8 + length);
    // Home batteries usually need about two hours to fill, and stop at 5 kW.
    const run = (size, nodes) => {
      if (!engine._compare_home(pricesAt, energyAt, billAt, count, size, Math.min(5, size / 2),
                                efficiency, nodes, costAt, gridAt, chargeAt))
        throw new Error("the engine rejected the input");
      return [...read(costAt, 3)];
    };
    const savings = sizes.map((size) => {
      const [without, rule] = run(size, 0);
      return without - rule;
    });
    const [without, rule, plan] = run(capacity, NODES);
    postMessage({ key, result: { without, rule, plan, savings,
                                 grid: read(gridAt, count), charge: read(chargeAt, count + 1) } });
    pointers.forEach((pointer) => engine._free(pointer));
  } catch (error) {
    postMessage({ key, error: String(error) });
  }
};
