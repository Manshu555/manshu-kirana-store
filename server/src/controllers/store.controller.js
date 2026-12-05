import { StoreSettings } from '../models/StoreSettings.js';
import { computeStoreStatus } from '../services/storeStatus.service.js';

export async function publicSettings(_req, res) {
  const s = await StoreSettings.get();
  res.json({
    success: true,
    data: {
      storeName: s.storeName,
      tagline: s.tagline,
      logoUrl: s.logoUrl,
      contactPhone: s.contactPhone,
      whatsappNumber: s.whatsappNumber,
      email: s.email,
      address: s.address,
      city: s.city,
      mapLink: s.mapLink,
      businessHours: s.businessHours,
      deliveryEnabled: s.deliveryEnabled,
      deliveryFee: s.deliveryFee,
      freeDeliveryAbove: s.freeDeliveryAbove,
      minOrderAmount: s.minOrderAmount,
      deliveryAreas: s.deliveryPincodes.filter((p) => p.isActive).map((p) => ({ pincode: p.pincode, area: p.area })),
      deliveryWindows: s.deliveryWindows.filter((w) => w.isActive).map((w) => ({ id: w.id, label: w.label })),
      pickupEnabled: s.pickupEnabled,
      pickupAddress: s.pickupAddress,
      pickupInstructions: s.pickupInstructions,
      codEnabled: s.codEnabled,
      banners: s.banners.filter((b) => b.isActive),
      social: s.social,
      status: computeStoreStatus(s),
    },
  });
}

export async function storeStatus(_req, res) {
  const s = await StoreSettings.get();
  res.json({ success: true, data: computeStoreStatus(s) });
}

export async function checkDelivery(req, res) {
  const { pincode } = req.valid.query;
  const s = await StoreSettings.get();
  const area = s.deliveryPincodes.find((p) => p.pincode === pincode && p.isActive);
  const deliverable = Boolean(area) && s.deliveryEnabled;
  res.json({
    success: true,
    data: {
      pincode,
      deliverable,
      area: area?.area || null,
      deliveryFee: area?.fee ?? s.deliveryFee,
      freeDeliveryAbove: s.freeDeliveryAbove,
      pickupEnabled: s.pickupEnabled,
      message: deliverable
        ? `We deliver to ${area.area} (${pincode})`
        : s.pickupEnabled
          ? `We don't deliver to ${pincode} yet. You can still order for store pickup.`
          : `Sorry, we don't deliver to ${pincode} yet.`,
    },
  });
}
