import { DELIVERY_FAILURE_REASONS } from '../../models/DeliveryRoute.js';

/**
 * Texts and keyboards for the delivery bot, in Hindi (default) or English. Pure functions.
 *
 * Privacy: Telegram messages carry only the customer's first name and area, plus the stop's map
 * point inside the Navigate link. Full address and phone are for the authenticated Mini App (Phase 4).
 * Plain text only (no Markdown), so names cannot break formatting.
 *
 * Callback data (≤ 64 bytes): `<action>:<id>[:<arg>]`
 *   st:<routeObjectId>          start route
 *   dl:<stopId>                 mark delivered
 *   fl:<stopId>                 ask failure reason
 *   fr:<stopId>:<reasonIndex>   fail with reason
 *   rt                          show remaining route
 *   lc                          ask for location
 */

const T = {
  hi: {
    notLinked: 'यह बॉट मंशु किराना स्टोर के डिलीवरी स्टाफ़ के लिए है। जुड़ने के लिए स्टोर से अपना लिंक माँगें।',
    linkInvalid: 'यह लिंक गलत है या इसकी समय-सीमा ख़त्म हो गई है। स्टोर से नया लिंक माँगें।',
    linkedElsewhere: 'यह Telegram खाता पहले से किसी और डिलीवरी व्यक्ति से जुड़ा है। स्टोर से संपर्क करें।',
    linked: (name) => `नमस्ते ${name}! आपका Telegram खाता जुड़ गया। नया रूट मिलने पर यहीं संदेश आएगा।`,
    help: 'आदेश:\n/route – आज का रूट\n/location – अपनी लोकेशन भेजें\n/help – मदद',
    noRoute: 'अभी आपके पास कोई सक्रिय रूट नहीं है।',
    assigned: (r) => `🚚 नया डिलीवरी रूट ${r.routeId}\nस्टॉप: ${r.progress.total}`,
    progress: (r) => `${r.routeId} · डिलीवर ${r.progress.delivered} · असफल ${r.progress.failed} · बाकी ${r.progress.remaining}`,
    next: (s, n, total) => `अगला स्टॉप ${n}/${total}: ${s.customer.firstName || 'ग्राहक'}${s.customer.area ? ` — ${s.customer.area}` : ''}`,
    cod: (rupees) => `💵 नकद लें: ${rupees}`,
    paid: '✅ पहले से भुगतान',
    unreachableStop: '⚠️ इस स्टॉप तक सड़क मार्ग नहीं मिला',
    totals: (km, min) => `बाकी दूरी ${km} · लगभग ${min}`,
    allDone: (r) => `🎉 रूट ${r.routeId} पूरा! डिलीवर ${r.progress.delivered}, असफल ${r.progress.failed}। धन्यवाद।`,
    started: 'डिलीवरी शुरू। सुरक्षित चलाएँ।',
    startFirst: 'पहले "डिलीवरी शुरू करें" दबाएँ।',
    routeOver: 'यह रूट अब सक्रिय नहीं है।',
    alreadyDone: 'यह स्टॉप पहले ही अपडेट हो चुका है।',
    delivered: 'डिलीवर दर्ज हुआ ✅',
    failedSaved: 'असफल डिलीवरी दर्ज हुई। स्टोर को सूचना मिल गई।',
    pickReason: 'डिलीवरी क्यों नहीं हुई?',
    askNote: 'कारण एक छोटे संदेश में लिखें (10 मिनट के अंदर)।',
    noteTooShort: 'कृपया 3 से 200 अक्षरों में कारण लिखें।',
    askLocation:
      'नीचे "📍 लोकेशन भेजें" दबाएँ।\nलगातार अपडेट के लिए: 📎 → Location → "Share My Live Location" चुनें। लाइव लोकेशन से रूट अपने-आप सही रहता है।',
    sendLocationButton: '📍 लोकेशन भेजें',
    locationSaved: 'लोकेशन मिल गई। अगली डिलीवरी के बाद रूट इसी से बनेगा।',
    liveStarted: (min) => `लाइव लोकेशन चालू (${min} मिनट)। धन्यवाद।`,
    locationRejected: 'यह लोकेशन नहीं ली जा सकी। अपनी अभी की लोकेशन सीधे भेजें (फ़ॉरवर्ड या चुनी हुई जगह नहीं)।',
    needLocation: '📍 रूट अपडेट करने के लिए अपनी ताज़ा लोकेशन भेजें। तब तक पुराना क्रम चलेगा।',
    routingFailed: 'रास्ता अभी दोबारा नहीं बन सका; पिछला क्रम जारी है।',
    error: 'कुछ गड़बड़ हुई। थोड़ी देर बाद फिर कोशिश करें।',
    routeCancelled: (id) => `⛔ स्टोर ने रूट ${id} रद्द कर दिया है। बाकी ऑर्डर डिलीवर न करें — सामान दुकान पर वापस लाएँ।`,
    stopCancelled: (name) => `⛔ स्टोर ने ${name || 'ग्राहक'} का ऑर्डर रद्द कर दिया है। यह स्टॉप छोड़ दें।`,
    stopDeliveredByStore: (name) => `ℹ️ स्टोर ने ${name || 'ग्राहक'} का ऑर्डर डिलीवर दर्ज कर दिया है।`,
    routeUpdatedByStore: '🔄 स्टोर ने आपका रूट अपडेट किया है।',
    btnStart: '▶️ डिलीवरी शुरू करें',
    btnDelivered: '✅ डिलीवर हुआ',
    btnFailed: '❌ डिलीवरी नहीं हुई',
    btnNavigate: '🧭 नेविगेट (Google Maps)',
    btnLocation: '📍 लोकेशन भेजें',
    btnRoute: '🗺 बाकी रूट',
    btnMap: '🗺 लाइव मैप खोलें',
    reasons: {
      customer_unreachable: 'ग्राहक से संपर्क नहीं',
      customer_not_home: 'ग्राहक घर पर नहीं',
      address_not_found: 'पता नहीं मिला',
      customer_refused: 'ग्राहक ने मना किया',
      payment_issue: 'भुगतान की समस्या',
      vehicle_problem: 'वाहन खराब',
      other: 'अन्य कारण',
    },
  },
  en: {
    notLinked: 'This bot is for Manshu Kirana Store delivery staff. Ask the store for your link to join.',
    linkInvalid: 'This link is wrong or has expired. Ask the store for a new one.',
    linkedElsewhere: 'This Telegram account is already linked to another delivery person. Please contact the store.',
    linked: (name) => `Hello ${name}! Your Telegram account is linked. New routes will arrive here.`,
    help: 'Commands:\n/route – today’s route\n/location – send your location\n/help – help',
    noRoute: 'You have no active route right now.',
    assigned: (r) => `🚚 New delivery route ${r.routeId}\nStops: ${r.progress.total}`,
    progress: (r) => `${r.routeId} · delivered ${r.progress.delivered} · failed ${r.progress.failed} · left ${r.progress.remaining}`,
    next: (s, n, total) => `Next stop ${n}/${total}: ${s.customer.firstName || 'Customer'}${s.customer.area ? ` — ${s.customer.area}` : ''}`,
    cod: (rupees) => `💵 Collect cash: ${rupees}`,
    paid: '✅ Already paid',
    unreachableStop: '⚠️ No road route found to this stop',
    totals: (km, min) => `Remaining ${km} · about ${min}`,
    allDone: (r) => `🎉 Route ${r.routeId} complete! Delivered ${r.progress.delivered}, failed ${r.progress.failed}. Thank you.`,
    started: 'Delivery started. Ride safe.',
    startFirst: 'Tap "Start delivery" first.',
    routeOver: 'This route is no longer active.',
    alreadyDone: 'This stop was already updated.',
    delivered: 'Marked delivered ✅',
    failedSaved: 'Failed delivery recorded. The store has been told.',
    pickReason: 'Why could the delivery not be made?',
    askNote: 'Type the reason in one short message (within 10 minutes).',
    noteTooShort: 'Please write the reason in 3 to 200 characters.',
    askLocation:
      'Tap "📍 Send location" below.\nFor continuous updates: 📎 → Location → "Share My Live Location". Live location keeps the route order right automatically.',
    sendLocationButton: '📍 Send location',
    locationSaved: 'Location received. The route will be planned from here after your next delivery.',
    liveStarted: (min) => `Live location on (${min} min). Thank you.`,
    locationRejected: 'That location could not be used. Send your current location directly (not forwarded or a picked place).',
    needLocation: '📍 Send a fresh location to update the route. The current order stays until then.',
    routingFailed: 'The route could not be re-planned right now; the previous order continues.',
    error: 'Something went wrong. Please try again shortly.',
    routeCancelled: (id) => `⛔ The store cancelled route ${id}. Do not deliver the remaining orders — bring them back to the shop.`,
    stopCancelled: (name) => `⛔ The store cancelled ${name || 'the customer'}'s order. Skip this stop.`,
    stopDeliveredByStore: (name) => `ℹ️ The store marked ${name || 'the customer'}'s order as delivered.`,
    routeUpdatedByStore: '🔄 The store updated your route.',
    btnStart: '▶️ Start delivery',
    btnDelivered: '✅ Delivered',
    btnFailed: '❌ Not delivered',
    btnNavigate: '🧭 Navigate (Google Maps)',
    btnLocation: '📍 Send location',
    btnRoute: '🗺 Remaining route',
    btnMap: '🗺 Open live map',
    reasons: {
      customer_unreachable: 'Customer unreachable',
      customer_not_home: 'Customer not home',
      address_not_found: 'Address not found',
      customer_refused: 'Customer refused',
      payment_issue: 'Payment issue',
      vehicle_problem: 'Vehicle problem',
      other: 'Other reason',
    },
  },
};

export const t = (lang) => T[lang === 'en' ? 'en' : 'hi'];

const rupees = (paise) => `₹${((paise || 0) / 100).toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
const km = (m) => (m == null ? null : `${(m / 1000).toFixed(1)} km`);
const minutes = (s) => (s == null ? null : `${Math.max(1, Math.round(s / 60))} min`);

/** Google Maps turn-by-turn link to a stop (Google gives the directions; we give the stop order). */
export function navigateUrl(coords) {
  return `https://www.google.com/maps/dir/?api=1&destination=${coords.lat.toFixed(6)},${coords.lng.toFixed(6)}&travelmode=driving`;
}

const pendingStops = (dto) => dto.stops.filter((s) => s.status === 'pending');

function routeLines(dto, L) {
  const lines = pendingStops(dto).map((s, i) => `${i + 1}. ${s.customer.firstName || '—'}${s.customer.area ? ` — ${s.customer.area}` : ''}${s.payment?.codAmountPaise ? ` · ${rupees(s.payment.codAmountPaise)}` : ''}${s.unreachable ? ' ⚠️' : ''}`);
  const d = km(dto.totals.remainingDistanceMeters);
  const m = minutes(dto.totals.remainingDurationSeconds);
  if (d && m) lines.push('', L.totals(d, m));
  return lines;
}

function mapButton(L, driverAppUrl) {
  return driverAppUrl ? [{ text: L.btnMap, web_app: { url: driverAppUrl } }] : null;
}

/** The message a driver gets when a route is assigned (and for /route before starting). */
export function assignedMessage(dto, lang, { driverAppUrl = '' } = {}) {
  const L = t(lang);
  const text = [L.assigned(dto), '', ...routeLines(dto, L)].join('\n');
  const rows = [mapButton(L, driverAppUrl), [{ text: L.btnStart, callback_data: `st:${dto.id}` }], [{ text: L.btnLocation, callback_data: 'lc' }]].filter(Boolean);
  return { text, reply_markup: { inline_keyboard: rows } };
}

/** Card for the next stop with the delivery controls. */
export function nextStopMessage(dto, lang, { driverAppUrl = '', notice = '' } = {}) {
  const L = t(lang);
  const pending = pendingStops(dto);
  if (pending.length === 0) return { text: [notice, L.allDone(dto)].filter(Boolean).join('\n\n') };
  const s = pending[0];
  const n = dto.stops.length - pending.length + 1;
  const lines = [];
  if (notice) lines.push(notice, '');
  lines.push(L.next(s, n, dto.stops.length));
  lines.push(s.payment?.codAmountPaise ? L.cod(rupees(s.payment.codAmountPaise)) : L.paid);
  if (s.unreachable) lines.push(L.unreachableStop);
  if (!dto.location.fresh) lines.push('', L.needLocation);
  lines.push('', L.progress(dto));
  const rows = [
    [
      { text: L.btnDelivered, callback_data: `dl:${s.id}` },
      { text: L.btnFailed, callback_data: `fl:${s.id}` },
    ],
    s.coordinates ? [{ text: L.btnNavigate, url: navigateUrl(s.coordinates) }] : null,
    [
      { text: L.btnLocation, callback_data: 'lc' },
      { text: L.btnRoute, callback_data: 'rt' },
    ],
    mapButton(L, driverAppUrl),
  ].filter(Boolean);
  return { text: lines.join('\n'), reply_markup: { inline_keyboard: rows } };
}

export function remainingRouteMessage(dto, lang) {
  const L = t(lang);
  return { text: [L.progress(dto), '', ...routeLines(dto, L)].join('\n') };
}

export function reasonKeyboard(stopId, lang) {
  const L = t(lang);
  return {
    inline_keyboard: DELIVERY_FAILURE_REASONS.map((r, i) => [{ text: L.reasons[r], callback_data: `fr:${stopId}:${i}` }]),
  };
}

export function locationRequestMessage(lang) {
  const L = t(lang);
  return {
    text: L.askLocation,
    reply_markup: { keyboard: [[{ text: L.sendLocationButton, request_location: true }]], resize_keyboard: true, one_time_keyboard: true },
  };
}

export const removeKeyboard = { remove_keyboard: true };
