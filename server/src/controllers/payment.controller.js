import {
  getPaymentOrderState,
  getPublicPaymentConfig,
  initRazorpayOrder,
  processRazorpayWebhook,
  verifyClientPayment,
} from '../services/payment.service.js';
import { getUpiPaymentDetails, submitUpiUtr } from '../services/upiPayment.service.js';

export async function upiPaymentDetails(req, res) {
  const data = await getUpiPaymentDetails(req.user._id, req.valid.params.orderId);
  res.json({ success: true, data });
}

export async function submitUpiUtrHandler(req, res) {
  const data = await submitUpiUtr(req.user._id, req.valid.params.orderId, req.valid.body.utr);
  res.json({ success: true, data });
}

export async function paymentConfig(_req, res) {
  const data = await getPublicPaymentConfig();
  res.json({ success: true, data });
}

export async function initPayment(req, res) {
  const orderIdParam = req.valid.params?.orderId || req.valid.body?.orderId;
  const data = await initRazorpayOrder(req.user._id, orderIdParam);
  res.json({ success: true, data });
}

export async function verifyPayment(req, res) {
  const data = await verifyClientPayment(req.user._id, req.valid.body);
  res.json({ success: true, data });
}

export async function paymentOrderStatus(req, res) {
  const order = await getPaymentOrderState(req.user._id, req.valid.params.orderId);
  res.json({ success: true, data: { order } });
}

export async function razorpayWebhook(req, res) {
  const data = await processRazorpayWebhook({
    rawBody: req.body,
    signatureHeader: req.get('x-razorpay-signature'),
    eventId: req.get('x-razorpay-event-id'),
  });
  res.status(200).json({ success: true, data });
}
