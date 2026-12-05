import { StoreSettings, effectiveWindows } from '../models/StoreSettings.js';
import { computeStoreStatus } from '../services/storeStatus.service.js';
import { listAvailableSlots } from '../services/slot.service.js';

export async function publicSettings(_req, res) {
  const s = await StoreSettings.get();
  res.json({
    success: true,
    data: {
      storeName: s.storeName,
      storeNameHi: s.storeNameHi,
      tagline: s.tagline,
      taglineHi: s.taglineHi,
      defaultLanguage: s.defaultLanguage,
      showFirstVisitLanguagePrompt: s.showFirstVisitLanguagePrompt,
      showSecondLanguageOnTiles: s.showSecondLanguageOnTiles !== false,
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
      deliveryWindows: effectiveWindows(s, 'home_delivery').filter((w) => w.isActive).map((w) => ({ id: w.id, label: w.label, start: w.start, end: w.end })),
      pickupEnabled: s.pickupEnabled,
      pickupAddress: s.pickupAddress,
      pickupInstructions: s.pickupInstructions,
      pickupInstructionsHi: s.pickupInstructionsHi,
      codEnabled: s.codEnabled,
      requireWholesaleApproval: s.requireWholesaleApproval !== false,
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
      // code for the translated client message; message stays as the English fallback
      code: deliverable ? 'DELIVERABLE' : s.pickupEnabled ? 'PICKUP_ONLY' : 'NOT_SERVED',
      message: deliverable
        ? `We deliver to ${area.area} (${pincode})`
        : s.pickupEnabled
          ? `We don't deliver to ${pincode} yet. You can still order for store pickup.`
          : `Sorry, we don't deliver to ${pincode} yet.`,
    },
  });
}

export async function storeSlots(req, res) {
  const { method, pincode } = req.valid.query;
  const data = await listAvailableSlots({ method, pincode: pincode || null });
  res.json({ success: true, data });
}
