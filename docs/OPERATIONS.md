# Manshu Kirana Store — Daily Shop Operations / दुकान संचालन गाइड

## 1. Opening, Closing & Pausing Orders / दुकान खोलना, बंद करना और ऑर्डर रोकना
- **English**: Open **Admin → Store settings**. Use **Live store status** to follow business hours (`auto`), keep open (`force_open`), or close immediately (`force_closed`). During rush hours or stock counting, click **Pause orders** and optionally enter a bilingual message.
- **हिंदी**: **एडमिन → दुकान की सेटिंग** खोलें। समय के अनुसार चलाने, हमेशा खुला रखने या तुरंत बंद करने के लिए **दुकान की स्थिति** चुनें। भीड़ या स्टॉक गिनती के समय **ऑर्डर रोकें** दबाएँ।

## 2. Managing Loose Products (Dal, Rice, Sugar, Atta) / खुला सामान (दाल, चावल, चीनी, आटा)
- **English**: Stock for loose items is tracked in grams (`g`), millilitres (`ml`), or pieces (`piece`), and displayed in `kg` / `L`. Customers are charged for **exactly the quantity they ordered**. Packers weigh out that exact ordered amount. If physical stock differs (spillage, scale drift), record a **Weighing variance** adjustment in **Admin → Inventory** (never edit past orders).
- **हिंदी**: खुले सामान का स्टॉक ग्राम/मि.ली. में गिना जाता है और किलो/लीटर में दिखता है। ग्राहक से **उसी मात्रा के पैसे लिए जाते हैं जितना उसने ऑर्डर किया है**। पैकिंग करते समय ठीक उतनी ही मात्रा तौलें। यदि बोरी में तौल का अंतर मिले, तो **एडमिन → स्टॉक** में जाकर **तौल का अंतर (Weighing variance)** दर्ज करें।

## 3. Packing Queue & WhatsApp Updates / पैकिंग कतार और व्हाट्सऐप अपडेट
- **English**: Confirm `Pending` orders in **Admin → Orders**. Open **Admin → Packing** to see the consolidated pick list (total kg/L per item across orders), check off items, print slips, and click **Mark Packed**. Use **Send update on WhatsApp** to open WhatsApp with a prefilled message in the customer's language and press Send.
- **हिंदी**: **एडमिन → ऑर्डर** में नए ऑर्डर पक्के करें। **एडमिन → पैकिंग** में कुल पिक-लिस्ट देखकर सामान तौलें, पर्ची प्रिंट करें और **पैक हो गया** दबाएँ। ग्राहक को जानकारी भेजने के लिए **व्हाट्सऐप पर अपडेट भेजें** दबाकर WhatsApp में Send करें।

## 3a. Delivery Routes on Telegram / टेलीग्राम से डिलीवरी रूट
- **English**: Open **Admin → Delivery routes**. In **Delivery people**, add each rider once and send them their one-time **Telegram link** (works once, 30 minutes). In **Plan a route**, tick packed orders, choose the rider and goal (fastest / shortest / cheapest), press **Preview**, then **Create & assign**. The rider gets the route in Telegram, presses **Start delivery**, and marks each stop **Delivered** or **Not delivered** (with a reason). Follow progress in **Routes**; use **Recalculate** after the rider shares a fresh location, or **Cancel route** to send undelivered orders back to planning. Failed deliveries and finished routes are also sent to the owner's Telegram chat. Full guide: [DELIVERY_ROUTES.md](DELIVERY_ROUTES.md).
- **हिंदी**: **एडमिन → डिलीवरी रूट** खोलें। **डिलीवरी स्टाफ़** टैब में हर डिलीवरी वाले को एक बार जोड़ें और उसे एक बार चलने वाला **टेलीग्राम लिंक** भेजें (30 मिनट तक)। **रूट बनाएँ** में पैक हुए ऑर्डर चुनें, डिलीवरी वाला और लक्ष्य (सबसे तेज़ / सबसे छोटा / सबसे सस्ता) चुनें, **पहले देखें** दबाएँ, फिर **बनाएँ और सौंपें** दबाएँ। डिलीवरी वाले को टेलीग्राम में रूट मिलेगा — वह **डिलीवरी शुरू करें** दबाकर हर पते पर **डिलीवर हुआ** या **डिलीवरी नहीं हुई** (कारण के साथ) दबाएगा। **रूट** टैब में पूरा हाल देखें। जो डिलीवरी नहीं हुई, उसकी सूचना मालिक के टेलीग्राम पर भी आती है।

## 4. Backups & Stock Verification / बैकअप और स्टॉक जाँच
- Run **Verify ledger** in **Admin → Inventory** to confirm all stock movements reconcile.
- Export Products, Orders, and Stock Ledger regularly from **Admin → Import / Export**.
- Run `npm run backup` weekly on your computer.

---

## 5. Pilot Launch Owner Sign-Off Checklist (§17.8)
Before inviting real customers on the free-tier pilot, the shop owner confirms:
- [ ] **Cold starts**: The free API sleeps after 15 minutes idle; the first request after sleep may take ~30–60 seconds.
- [ ] **No SLA**: Render Free may restart at any time; customers have shop phone/WhatsApp as backup.
- [ ] **Delayed webhooks**: Online payment webhooks arriving during sleep can take extra minutes to settle.
- [ ] **Delayed expiry sweep**: Unpaid online orders release reserved stock when the API wakes or when read.
- [ ] **Manual backups**: Free Atlas M0 has no point-in-time recovery; data since the last backup can be lost.
- [ ] **Paid upgrade policy**: Moving to an always-on 24/7 API requires separate written approval.

Signed by: ________________________   Date: _______________   Doc Version: Rev 3.1
