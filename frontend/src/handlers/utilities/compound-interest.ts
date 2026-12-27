import { number, whole } from "../numbers";
import { table, type Handler } from "../types";
const periods: Record<string, number> = {
  yearly: 1,
  quarterly: 4,
  monthly: 12,
  daily: 365,
};
const money = (n: number) =>
  n.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
const handler: Handler = (_, options) => {
  const start = number(options.principal, "starting amount", 0, 1e12),
    monthly = number(options.contribution, "monthly contribution", 0, 1e9),
    rate = number(options.rate, "annual rate", 0, 100) / 100,
    years = whole(options.years, "years", 1, 100),
    n = periods[options.compounding];
  const effective = (1 + rate / n) ** n - 1;
  // One rate per month gives the same yearly growth as the chosen compounding.
  const step = (1 + effective) ** (1 / 12) - 1;
  const balance = (year: number) => {
    const growth = (1 + effective) ** year;
    return start * growth + monthly * (step ? (growth - 1) / step : year * 12);
  };
  const final = balance(years),
    paid = start + monthly * 12 * years;
  const rows = [
    { label: "Final balance", value: money(final) },
    { label: "Total paid in", value: money(paid) },
    { label: "Interest earned", value: money(final - paid) },
    {
      label: "Effective annual rate",
      value: (effective * 100).toFixed(3) + "%",
    },
    ...Array.from({ length: years }, (_, i) => ({
      label: "After year " + (i + 1),
      value: money(balance(i + 1)),
    })),
  ];
  return {
    rows,
    text: table(rows),
    message:
      "Contributions are added at the end of each month. Taxes, fees and inflation are not included.",
  };
};
export default handler;
