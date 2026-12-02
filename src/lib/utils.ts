import { clsx, type ClassValue } from "clsx";

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

const brl = new Intl.NumberFormat("pt-BR", {
  style: "currency",
  currency: "BRL",
});
const integer = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 0 });
const decimal = new Intl.NumberFormat("pt-BR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const compact = new Intl.NumberFormat("pt-BR", {
  notation: "compact",
  maximumFractionDigits: 1,
});

export const formatCurrency = (v: number) => brl.format(v);
export const formatInteger = (v: number) => integer.format(v);
export const formatDecimal = (v: number) => decimal.format(v);
export const formatPercent = (v: number) => `${decimal.format(v)}%`;
/** "R$ 1M", "R$ 250 mil" */
export const formatCompactCurrency = (v: number) => `R$ ${compact.format(v)}`;
export const formatRoas = (v: number) => decimal.format(v);
