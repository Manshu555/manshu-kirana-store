import { describe, expect, it } from 'vitest';
import { renderPackingSlip } from './packingSlip.js';

/**
 * Minimal stand-in for a browser document. It records which elements are created
 * and fails the test if anything tries to parse HTML (innerHTML / outerHTML / insertAdjacentHTML).
 */
function fakeDocument() {
  const created = [];
  const noHtml = () => {
    throw new Error('HTML parsing used — packing slip must use textContent');
  };
  const makeNode = (tag) => {
    const node = {
      tag,
      attrs: {},
      children: [],
      _text: '',
      setAttribute(k, v) {
        this.attrs[k] = v;
      },
      appendChild(c) {
        this.children.push(c);
        return c;
      },
      replaceChildren(...c) {
        this.children = c;
      },
      set textContent(v) {
        this.children = [];
        this._text = v;
      },
      get textContent() {
        return this._text + this.children.map((c) => c.textContent).join('');
      },
      insertAdjacentHTML: noHtml,
    };
    Object.defineProperty(node, 'innerHTML', { set: noHtml, get: noHtml });
    Object.defineProperty(node, 'outerHTML', { set: noHtml, get: noHtml });
    return node;
  };
  return {
    title: '',
    created,
    body: makeNode('body'),
    createElement(tag) {
      created.push(tag);
      return makeNode(tag);
    },
    createTextNode(text) {
      return { tag: '#text', textContent: text };
    },
  };
}

const t = (key, opts = {}) => `${key}${opts.orderId ? `:${opts.orderId}` : ''}${opts.amount ? `:${opts.amount}` : ''}`;
const formatPrice = (p) => `₹${p / 100}`;

const PAYLOAD = '<img src=x onerror=alert(document.cookie)>';
const SCRIPT = '<script>fetch("/api/v1/admin/settings")</script>';

const order = {
  orderId: 'MKS-1001',
  customerLanguage: 'en',
  customer: { name: PAYLOAD, phone: '98765"><svg onload=alert(1)>' },
  shippingAddress: { line1: SCRIPT, city: '<b>Jarhagaon</b>', pincode: '495330' },
  deliverySlot: { date: '2026-12-07', label: '<i>5 PM batch</i>' },
  payment: { codAmount: 25000 },
  items: [{ name: PAYLOAD, nameHi: SCRIPT, qtyLabel: '<u>2 kg</u>', qtyLabelHi: '2 किलो' }],
};

describe('packing slip (audit H-1)', () => {
  it('prints customer-controlled HTML as plain text and creates no injected elements', () => {
    const doc = fakeDocument();
    renderPackingSlip(doc, order, { t, formatPrice });

    const allowed = new Set(['div', 'h1', 'p', 'strong', 'table', 'tbody', 'tr', 'td', 'br', 'small']);
    expect(doc.created.every((tag) => allowed.has(tag))).toBe(true);
    for (const bad of ['img', 'script', 'svg', 'b', 'i', 'u']) expect(doc.created).not.toContain(bad);

    const text = doc.body.textContent;
    expect(text).toContain(PAYLOAD);
    expect(text).toContain(SCRIPT);
    expect(text).toContain(`${SCRIPT}, <b>Jarhagaon</b> - 495330`);
    expect(text).toContain('<u>2 kg</u>');
    expect(text).toContain('packing.codCollect:₹250');
    expect(doc.title).toBe('packing.slipTitle:MKS-1001');
  });

  it('keeps the slip content for a normal pickup order', () => {
    const doc = fakeDocument();
    const plain = {
      ...order,
      customerLanguage: 'hi',
      customer: { name: 'Ramesh', phone: '9876501234' },
      shippingAddress: null,
      payment: { codAmount: 0 },
      items: [{ name: 'Atta', qtyLabel: '5 kg', qtyLabelHi: '5 किलो' }],
    };
    renderPackingSlip(doc, plain, { t, formatPrice });
    const text = doc.body.textContent;
    expect(text).toContain('Ramesh · 9876501234');
    expect(text).toContain('5 किलो');
    expect(text).toContain('packing.paidOnline');
    expect(doc.created).not.toContain('small');
  });
});
