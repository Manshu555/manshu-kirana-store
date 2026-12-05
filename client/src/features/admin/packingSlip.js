/**
 * Builds the printable packing slip with DOM APIs only.
 * Every value from the order (customer name, address, item names) is set with
 * textContent, so text such as "<img onerror=...>" prints as text and never runs
 * in the admin's session (security audit H-1). Do not switch this to innerHTML.
 */
const CELL = 'padding:8px;border-bottom:1px solid #ddd';

function el(doc, tag, { style, text } = {}, children = []) {
  const node = doc.createElement(tag);
  if (style) node.setAttribute('style', style);
  if (text !== undefined && text !== null) node.textContent = String(text);
  for (const child of children) if (child) node.appendChild(child);
  return node;
}

/**
 * @param {Document} doc   document of the print window
 * @param {object}   order packing-queue order
 * @param {{ t: Function, formatPrice: Function }} helpers
 */
export function renderPackingSlip(doc, order, { t, formatPrice }) {
  const isHiCust = order.customerLanguage === 'hi';
  const title = t('packing.slipTitle', { orderId: order.orderId });
  doc.title = title;

  const customer = order.customer || {};
  const addr = order.shippingAddress;
  const slot = order.deliverySlot || {};
  const codAmount = order.payment?.codAmount || 0;

  const rows = (order.items || []).map((it) =>
    el(doc, 'tr', {}, [
      el(doc, 'td', { style: CELL }, [
        doc.createTextNode(String(it.name ?? '')),
        it.nameHi ? el(doc, 'br') : null,
        it.nameHi ? el(doc, 'small', { text: it.nameHi }) : null,
      ]),
      el(doc, 'td', { style: `${CELL};font-size:18px;font-weight:700`, text: isHiCust ? it.qtyLabelHi : it.qtyLabel }),
    ]),
  );

  const container = el(doc, 'div', { style: 'font-family:sans-serif;padding:24px;max-width:700px;margin:auto' }, [
    el(doc, 'h1', { style: 'margin:0 0 8px', text: title }),
    el(doc, 'p', {}, [el(doc, 'strong', { text: customer.name ?? '' }), doc.createTextNode(` · ${customer.phone ?? ''}`)]),
    addr ? el(doc, 'p', { text: `${addr.line1 ?? ''}, ${addr.city ?? ''} - ${addr.pincode ?? ''}` }) : null,
    el(doc, 'p', { text: `${slot.date ?? ''} · ${slot.label ?? ''}` }),
    el(doc, 'p', {
      style: 'font-size:16px;font-weight:700',
      text: codAmount > 0 ? t('packing.codCollect', { amount: formatPrice(codAmount) }) : t('packing.paidOnline'),
    }),
    el(doc, 'table', { style: 'width:100%;border-collapse:collapse;margin-top:16px' }, [el(doc, 'tbody', {}, rows)]),
  ]);

  doc.body.replaceChildren(container);
  return container;
}
