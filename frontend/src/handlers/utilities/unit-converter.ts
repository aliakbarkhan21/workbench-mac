import { number, show } from "../numbers";
import { table, type Handler } from "../types";
import { units } from "../units";
const zero: Record<string, [scale: number, shift: number]> = {
  "Celsius (°C)": [1, 273.15],
  "Fahrenheit (°F)": [5 / 9, 459.67 * (5 / 9)],
  "Kelvin (K)": [1, 0],
};
const handler: Handler = (_, options) => {
  const value = number(options.value, "the value");
  const group = units[options.type],
    from = options[options.type];
  const convert = (to: string) => {
    if (options.type !== "temperature")
      return (value * group[from]) / group[to];
    const kelvin = value * zero[from][0] + zero[from][1];
    if (kelvin < -1e-9) throw Error("This is below absolute zero.");
    return (kelvin - zero[to][1]) / zero[to][0];
  };
  const rows = Object.keys(group)
    .filter((to) => to !== from)
    .map((to) => {
      const n = convert(to);
      return {
        label: to,
        value: show(
          Math.abs(n) < 1e-11 && options.type === "temperature" ? 0 : n,
        ),
      };
    });
  return { rows, text: table(rows) };
};
export default handler;
