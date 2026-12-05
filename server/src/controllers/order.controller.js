import {
  cancelCustomerOrder,
  createOrder,
  getCustomerOrder,
  listCustomerOrders,
} from '../services/order.service.js';
import { cancelAndRefundCustomerOrder } from '../services/payment.service.js';

export async function postOrder(req, res) {
  const { order, idempotentReplay } = await createOrder(req.user._id, {
    ...req.valid.body,
    customerLanguage: req.valid.body.customerLanguage || req.user.preferences?.language || 'en',
  });
  res.status(idempotentReplay ? 200 : 201).json({
    success: true,
    data: { order, idempotentReplay },
  });
}

export async function getOrders(req, res) {
  const data = await listCustomerOrders(req.user._id, req.valid.query);
  res.json({ success: true, data });
}

export async function getOrder(req, res) {
  const order = await getCustomerOrder(req.user._id, req.valid.params.orderId);
  res.json({ success: true, data: { order } });
}

export async function cancelOrder(req, res) {
  const { order, alreadyCancelled } = await cancelCustomerOrder(
    req.user._id,
    req.valid.params.orderId,
    req.valid.body,
  );
  const updated = alreadyCancelled ? order : await cancelAndRefundCustomerOrder(order);
  res.json({ success: true, data: { order: updated, alreadyCancelled } });
}
