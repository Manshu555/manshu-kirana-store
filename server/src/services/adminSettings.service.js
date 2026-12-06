import { StoreSettings, effectiveWindows } from '../models/StoreSettings.js';
import { ApiError } from '../utils/ApiError.js';

export function toAdminSettingsDTO(s) {
  return {
    storeName: s.storeName,
    tagline: s.tagline,
    storeNameHi: s.storeNameHi,
    taglineHi: s.taglineHi,
    defaultLanguage: s.defaultLanguage || 'en',
    showFirstVisitLanguagePrompt: s.showFirstVisitLanguagePrompt !== false,
    showSecondLanguageOnTiles: s.showSecondLanguageOnTiles !== false,
    logoUrl: s.logoUrl || '',
    contactPhone: s.contactPhone || '',
    whatsappNumber: s.whatsappNumber || '',
    email: s.email || '',
    address: s.address || '',
    city: s.city || '',
    mapLink: s.mapLink || '',
    mode: s.mode || 'auto',
    ordersPaused: Boolean(s.ordersPaused),
    pauseMessage: s.pauseMessage || '',
    pauseMessageHi: s.pauseMessageHi || '',
    pausedUntil: s.pausedUntil ? new Date(s.pausedUntil).toISOString() : null,
    timezone: s.timezone || 'Asia/Kolkata',
    businessHours: (s.businessHours || []).map((h) => ({
      day: h.day,
      open: h.open,
      close: h.close,
      closed: Boolean(h.closed),
    })),
    closedDates: (s.closedDates || []).map((d) => ({ date: d.date, reason: d.reason || '' })),
    deliveryEnabled: s.deliveryEnabled !== false,
    storeCoordinates: s.storeCoordinates && Number.isFinite(s.storeCoordinates.lat) ? { lat: s.storeCoordinates.lat, lng: s.storeCoordinates.lng } : null,
    deliveryRadiusKm: s.deliveryRadiusKm ?? 10,
    geofenceEnabled: s.geofenceEnabled !== false,
    routing: {
      objective: s.routing?.objective || 'duration',
      costPerKmPaise: s.routing?.costPerKmPaise ?? 500,
      costPerHourPaise: s.routing?.costPerHourPaise ?? 0,
      staleLocationMinutes: s.routing?.staleLocationMinutes ?? 10,
    },
    deliveryDays: [...(s.deliveryDays || [])],
    deliveryBlackoutDates: [...(s.deliveryBlackoutDates || [])],
    acceptOrdersWhenClosed: s.acceptOrdersWhenClosed !== false,
    deliveryWindows: effectiveWindows(s, 'home_delivery').map((w) => ({
      id: w.id,
      label: w.label,
      start: w.start,
      end: w.end,
      days: [...(w.days || [])],
      cutoffMinutes: w.cutoffMinutes ?? 60,
      capacity: w.capacity ?? 0,
      isActive: w.isActive !== false,
    })),
    maxDaysAhead: s.maxDaysAhead ?? 2,
    deliveryFee: s.deliveryFee ?? 3000,
    freeDeliveryAbove: s.freeDeliveryAbove ?? 49900,
    minOrderAmount: s.minOrderAmount ?? 19900,
    deliveryPincodes: (s.deliveryPincodes || []).map((p) => ({
      pincode: p.pincode,
      area: p.area || '',
      fee: p.fee ?? null,
      isActive: p.isActive !== false,
    })),
    pickupEnabled: s.pickupEnabled !== false,
    pickupInstructions: s.pickupInstructions || '',
    pickupInstructionsHi: s.pickupInstructionsHi || '',
    pickupAddress: s.pickupAddress || '',
    pickupWindows: effectiveWindows(s, 'store_pickup').map((w) => ({
      id: w.id,
      label: w.label,
      start: w.start,
      end: w.end,
      days: [...(w.days || [])],
      cutoffMinutes: w.cutoffMinutes ?? 60,
      capacity: w.capacity ?? 0,
      isActive: w.isActive !== false,
    })),
    codEnabled: s.codEnabled !== false,
    codMaxAmount: s.codMaxAmount ?? 0,
    onlinePaymentEnabled: s.onlinePaymentEnabled !== false,
    paymentTimeoutMinutes: s.paymentTimeoutMinutes ?? 30,
    upiCheckoutEnabled: s.upiCheckoutEnabled !== false,
    upiId: s.upiId || '',
    upiPayeeName: s.upiPayeeName || '',
    upiQrUrl: s.upiQrUrl || '',
    defaultLowStockThreshold: s.defaultLowStockThreshold ?? 5,
    defaultLooseLowStock: {
      g: s.defaultLooseLowStock?.g ?? 2000,
      ml: s.defaultLooseLowStock?.ml ?? 2000,
      piece: s.defaultLooseLowStock?.piece ?? 20,
    },
    hindiFuzzySearchEnabled: s.hindiFuzzySearchEnabled !== false,
    requireWholesaleApproval: s.requireWholesaleApproval !== false,
    deploymentStage: s.deploymentStage || 'development',
    launchAcceptance: s.launchAcceptance?.acceptedAt
      ? {
          acceptedBy: String(s.launchAcceptance.acceptedBy),
          acceptedAt: new Date(s.launchAcceptance.acceptedAt).toISOString(),
          docVersion: s.launchAcceptance.docVersion || '',
        }
      : null,
    banners: s.banners || [],
    social: s.social || { instagram: '', facebook: '', youtube: '' },
  };
}

export async function getAdminSettings() {
  const doc = await StoreSettings.get();
  return toAdminSettingsDTO(doc.toObject());
}

export async function updateAdminSettings(body) {
  const doc = await StoreSettings.get();
  if (body.deploymentStage && body.deploymentStage !== 'development' && !doc.launchAcceptance?.acceptedAt) {
    throw ApiError.coded(
      409,
      'LAUNCH_ACCEPTANCE_REQUIRED',
      'Owner launch acceptance (§17.8) must be recorded before switching out of development stage',
    );
  }
  Object.assign(doc, body);
  if (body.pausedUntil !== undefined) {
    doc.pausedUntil = body.pausedUntil ? new Date(body.pausedUntil) : null;
  }
  await doc.save();
  return toAdminSettingsDTO(doc.toObject());
}

export async function acceptLaunchChecklist({ stage = 'pilot', docVersion = 'Rev 3.1' }, adminUser) {
  const doc = await StoreSettings.get();
  doc.launchAcceptance = {
    acceptedBy: adminUser._id,
    acceptedAt: new Date(),
    docVersion,
  };
  doc.deploymentStage = stage;
  await doc.save();
  return toAdminSettingsDTO(doc.toObject());
}

export async function pauseStoreOrders({ message = '', messageHi = '', until = null }) {
  const doc = await StoreSettings.get();
  doc.ordersPaused = true;
  doc.pauseMessage = message;
  doc.pauseMessageHi = messageHi;
  doc.pausedUntil = until ? new Date(until) : null;
  await doc.save();
  return toAdminSettingsDTO(doc.toObject());
}

export async function resumeStoreOrders() {
  const doc = await StoreSettings.get();
  doc.ordersPaused = false;
  doc.pausedUntil = null;
  await doc.save();
  return toAdminSettingsDTO(doc.toObject());
}

export async function setStoreMode({ mode }) {
  const doc = await StoreSettings.get();
  doc.mode = mode;
  await doc.save();
  return toAdminSettingsDTO(doc.toObject());
}
