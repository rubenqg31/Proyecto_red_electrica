// Runs the C++ engine for the water heater page, away from the page itself.
importScripts("engine.js?v=202612292122");

const ready = createEngine();
const NAMES = ["thermostat", "one", "two", "plan"];

onmessage = async ({ data }) => {
  const { key, price, clock, litres, power, loss, showers, setpoint } = data;
  try {
    const engine = await ready;
    const count = price.length, width = count + 1;
    const pointers = [count * 8, count * 4, 24 * 8, 4 * 8 * 8, 4 * width * 8].map((size) => engine._malloc(size));
    const [priceAt, clockAt, showersAt, summaryAt, tempAt] = pointers;
    engine.HEAPF64.set(price, priceAt / 8);
    engine.HEAP32.set(clock, clockAt / 4);
    engine.HEAPF64.set(showers, showersAt / 8);
    const ok = engine._compare_heater(priceAt, clockAt, count, litres, power, loss, showersAt,
                                      setpoint, summaryAt, tempAt);
    const read = (pointer, length) => engine.HEAPF64.slice(pointer / 8, pointer / 8 + length);
    const runs = {};
    NAMES.forEach((name, i) => {
      const [cost, cold, below, degrees, start1, length1, start2, length2] = read(summaryAt + i * 64, 8);
      runs[name] = {
        cost, cold, below, setpoint: degrees,
        windows: [[start1, length1], [start2, length2]].filter(([, length]) => length > 0),
        temp: read(tempAt + i * width * 8, width),
      };
    });
    pointers.forEach((pointer) => engine._free(pointer));
    if (!ok) throw new Error("the engine rejected the input");
    postMessage({ key, runs });
  } catch (error) {
    postMessage({ key, error: String(error) });
  }
};
