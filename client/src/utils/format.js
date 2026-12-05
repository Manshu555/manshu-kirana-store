const inrWhole = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0, minimumFractionDigits: 0 });
const inrExact = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 2 });

/** Formats integer paise as ₹ (e.g. 1250 → "₹12.50", 5000 → "₹50"). */
export function formatPrice(paise) {
  const n = Number(paise) || 0;
  return n % 100 === 0 ? inrWhole.format(n / 100) : inrExact.format(n / 100);
}

export function pluralize(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function cn(...classes) {
  return classes.flat().filter(Boolean).join(' ');
}
