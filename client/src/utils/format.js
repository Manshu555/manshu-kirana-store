const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 });

/** Formats integer paise as ₹ (e.g. 4950 → "₹49.50", 5000 → "₹50"). */
export function formatPrice(paise) {
  const rupees = (Number(paise) || 0) / 100;
  return inr.format(rupees);
}

export function pluralize(n, one, many = `${one}s`) {
  return `${n} ${n === 1 ? one : many}`;
}

export function cn(...classes) {
  return classes.flat().filter(Boolean).join(' ');
}
