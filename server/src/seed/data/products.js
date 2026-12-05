/**
 * Seed catalogue. Prices are in RUPEES here and converted to paise by the seeder.
 * Variant tuple: [label, unitValue, unit, mrp, price, stock]
 * Flags: b = best seller, d = daily essential, f = featured (recommended)
 */
const P = (name, brand, category, variants, flags = '', tags = [], description = '', extra = {}) => ({
  name, brand, category, variants, flags, tags, description, ...extra,
});

const L = (skuSuffix, loose, stock, label) => ({
  kind: 'loose',
  skuSuffix,
  loose,
  stock,
  label,
});

export const products = [
  // ── Fruits & Vegetables ──────────────────────────────────────────────
  P('Fresh Onion', 'Manshu Fresh', 'fruits-vegetables', [['1 kg', 1, 'kg', 45, 38, 120], ['2 kg', 2, 'kg', 90, 72, 60]], 'bd', ['pyaz', 'kanda', 'vegetable']),
  P('Fresh Potato', 'Manshu Fresh', 'fruits-vegetables', [['1 kg', 1, 'kg', 40, 32, 150], ['3 kg', 3, 'kg', 120, 89, 40]], 'bd', ['aloo', 'batata', 'vegetable']),
  P('Tomato Hybrid', 'Manshu Fresh', 'fruits-vegetables', [['500 g', 500, 'g', 30, 24, 90], ['1 kg', 1, 'kg', 60, 46, 70]], 'bd', ['tamatar', 'vegetable']),
  P('Banana Robusta', 'Manshu Fresh', 'fruits-vegetables', [['6 pcs', 6, 'piece', 48, 42, 60], ['1 dozen', 1, 'dozen', 90, 78, 40]], 'bf', ['kela', 'fruit']),
  P('Shimla Apple', 'Manshu Fresh', 'fruits-vegetables', [['500 g', 500, 'g', 110, 95, 45], ['1 kg', 1, 'kg', 210, 179, 30]], 'f', ['seb', 'fruit']),
  P('Green Chilli', 'Manshu Fresh', 'fruits-vegetables', [['100 g', 100, 'g', 12, 10, 80]], 'd', ['hari mirch', 'mirchi', 'vegetable']),
  P('Coriander Leaves', 'Manshu Fresh', 'fruits-vegetables', [['100 g', 100, 'g', 15, 12, 70]], 'd', ['dhania', 'kothmir', 'herb']),
  P('Ginger', 'Manshu Fresh', 'fruits-vegetables', [['250 g', 250, 'g', 40, 34, 50]], '', ['adrak', 'vegetable']),
  P('Lemon', 'Manshu Fresh', 'fruits-vegetables', [['4 pcs', 4, 'piece', 24, 20, 80]], 'd', ['nimbu', 'lime', 'fruit']),
  P('Cauliflower', 'Manshu Fresh', 'fruits-vegetables', [['1 pc (approx 500 g)', 1, 'piece', 40, 34, 35]], '', ['gobhi', 'phool gobi', 'vegetable']),
  P('Nagpur Orange', 'Manshu Fresh', 'fruits-vegetables', [['1 kg', 1, 'kg', 120, 99, 40]], 'f', ['santra', 'fruit']),
  P('Carrot (Gajar)', 'Manshu Fresh', 'fruits-vegetables', [['500 g', 500, 'g', 35, 29, 55]], '', ['gajar', 'vegetable']),

  // ── Dairy & Bakery ───────────────────────────────────────────────────
  P('Amul Taaza Toned Milk', 'Amul', 'dairy-bakery', [['500 ml', 500, 'ml', 28, 28, 200], ['1 litre', 1, 'l', 56, 56, 120]], 'bd', ['doodh', 'milk pouch']),
  P('Amul Gold Full Cream Milk', 'Amul', 'dairy-bakery', [['500 ml', 500, 'ml', 34, 34, 150]], 'd', ['doodh', 'full cream']),
  P('Amul Butter Pasteurised', 'Amul', 'dairy-bakery', [['100 g', 100, 'g', 62, 60, 80], ['500 g', 500, 'g', 295, 285, 40]], 'bdf', ['makhan', 'butter']),
  P('Amul Fresh Paneer', 'Amul', 'dairy-bakery', [['200 g', 200, 'g', 95, 90, 45]], 'b', ['cottage cheese', 'panir']),
  P('Mother Dairy Classic Curd', 'Mother Dairy', 'dairy-bakery', [['400 g', 400, 'g', 50, 47, 60], ['1 kg', 1, 'kg', 110, 104, 30]], 'd', ['dahi', 'yogurt', 'yoghurt']),
  P('Britannia Brown Bread', 'Britannia', 'dairy-bakery', [['400 g', 400, 'g', 55, 52, 40]], 'd', ['bread', 'whole wheat']),
  P('Harvest Gold White Bread', 'Harvest Gold', 'dairy-bakery', [['400 g', 400, 'g', 45, 44, 50]], 'd', ['bread', 'sandwich']),
  P('Amul Cheese Slices', 'Amul', 'dairy-bakery', [['200 g (10 slices)', 200, 'g', 150, 140, 35]], 'f', ['cheese']),
  P('Farm Fresh White Eggs', 'Manshu Fresh', 'dairy-bakery', [['6 pcs', 6, 'piece', 48, 45, 80], ['30 pcs tray', 30, 'piece', 225, 210, 20]], 'bd', ['anda', 'egg']),
  P('Amul Masti Spiced Buttermilk', 'Amul', 'dairy-bakery', [['200 ml', 200, 'ml', 15, 15, 100]], '', ['chaas', 'chhach']),
  P('Britannia Cake Rusk', 'Britannia', 'dairy-bakery', [['200 g', 200, 'g', 65, 58, 40]], '', ['rusk', 'toast']),

  // ── Atta, Rice & Dal ─────────────────────────────────────────────────
  P('Aashirvaad Shudh Chakki Atta', 'Aashirvaad', 'atta-rice-dal', [['1 kg', 1, 'kg', 72, 66, 60], ['5 kg', 5, 'kg', 330, 289, 45], ['10 kg', 10, 'kg', 640, 549, 20]], 'bdf', ['aata', 'atta', 'wheat flour', 'gehun']),
  P('Fortune Chakki Fresh Atta', 'Fortune', 'atta-rice-dal', [['5 kg', 5, 'kg', 305, 265, 30]], '', ['aata', 'wheat flour']),
  P('India Gate Basmati Rice Classic', 'India Gate', 'atta-rice-dal', [['1 kg', 1, 'kg', 220, 189, 40], ['5 kg', 5, 'kg', 1050, 899, 15]], 'bf', ['chawal', 'basmati']),
  P('Daawat Rozana Super Basmati Rice', 'Daawat', 'atta-rice-dal', [['5 kg', 5, 'kg', 590, 469, 25]], 'd', ['chawal', 'basmati']),
  P('Sona Masoori Rice', 'Manshu Staples', 'atta-rice-dal', [['5 kg', 5, 'kg', 420, 365, 30]], '', ['chawal', 'rice']),
  P('Tata Sampann Toor Dal', 'Tata Sampann', 'atta-rice-dal', [['1 kg', 1, 'kg', 210, 179, 50], ['500 g', 500, 'g', 108, 95, 40]], 'bd', ['arhar dal', 'tur dal', 'pigeon pea']),
  P('Tata Sampann Moong Dal', 'Tata Sampann', 'atta-rice-dal', [['1 kg', 1, 'kg', 190, 162, 35]], '', ['moong', 'yellow dal']),
  P('Chana Dal', 'Manshu Staples', 'atta-rice-dal', [
    ['1 kg', 1, 'kg', 120, 99, 45],
    L('LOOSE', {
      baseUnit: 'g',
      displayUnit: 'kg',
      rate: { pricePaise: 9600, perQty: 1000 },
      mrpRate: { pricePaise: 11000, perQty: 1000 },
      minQty: 250,
      stepQty: 50,
      maxQty: 10000,
      presetQtys: [250, 500, 750, 1000, 2000, 5000],
      allowCustomQty: true,
    }, 35000, 'Loose (per kg)'),
  ], '', ['bengal gram', 'chana', 'dal']),
  P('Rajma Chitra', 'Manshu Staples', 'atta-rice-dal', [['500 g', 500, 'g', 105, 89, 30]], '', ['kidney beans', 'rajmah']),
  P('Kabuli Chana', 'Manshu Staples', 'atta-rice-dal', [['1 kg', 1, 'kg', 190, 159, 25]], '', ['chickpeas', 'chole', 'chhole']),
  P('Aashirvaad Besan', 'Aashirvaad', 'atta-rice-dal', [['500 g', 500, 'g', 75, 65, 40]], '', ['gram flour', 'besan']),
  P('Rajdhani Sooji', 'Rajdhani', 'atta-rice-dal', [['500 g', 500, 'g', 40, 36, 45]], '', ['rava', 'semolina', 'suji']),
  P('Poha Medium', 'Manshu Staples', 'atta-rice-dal', [['500 g', 500, 'g', 45, 38, 50]], '', ['flattened rice', 'chivda']),

  // ── Oil & Masala ─────────────────────────────────────────────────────
  P('Fortune Sunlite Refined Sunflower Oil', 'Fortune', 'oil-masala', [['1 litre pouch', 1, 'l', 165, 145, 60], ['5 litre jar', 5, 'l', 820, 699, 15]], 'bdf', ['tel', 'cooking oil', 'sunflower']),
  P('Fortune Kachi Ghani Mustard Oil', 'Fortune', 'oil-masala', [['1 litre', 1, 'l', 190, 168, 40]], 'b', ['sarson tel', 'mustard']),
  P('Saffola Gold Edible Oil', 'Saffola', 'oil-masala', [['1 litre', 1, 'l', 225, 195, 30]], '', ['cooking oil', 'healthy oil']),
  P('Amul Pure Ghee', 'Amul', 'oil-masala', [['500 ml', 500, 'ml', 345, 330, 30], ['1 litre', 1, 'l', 680, 649, 20]], 'bf', ['desi ghee', 'clarified butter']),
  P('Tata Salt Iodised', 'Tata', 'oil-masala', [['1 kg', 1, 'kg', 30, 28, 150]], 'bd', ['namak', 'salt']),
  P('Madhur Pure Sugar', 'Madhur', 'oil-masala', [['1 kg', 1, 'kg', 60, 52, 80], ['5 kg', 5, 'kg', 290, 249, 25]], 'd', ['cheeni', 'shakkar', 'sugar']),
  P('MDH Deggi Mirch', 'MDH', 'oil-masala', [['100 g', 100, 'g', 98, 90, 40]], '', ['red chilli powder', 'lal mirch']),
  P('Everest Turmeric Powder', 'Everest', 'oil-masala', [['100 g', 100, 'g', 42, 38, 60]], 'd', ['haldi', 'turmeric']),
  P('Everest Garam Masala', 'Everest', 'oil-masala', [['100 g', 100, 'g', 92, 84, 35]], '', ['masala', 'spice mix']),
  P('Catch Jeera Whole', 'Catch', 'oil-masala', [['100 g', 100, 'g', 75, 65, 40]], '', ['cumin', 'jeera', 'zeera']),
  P('MDH Kitchen King Masala', 'MDH', 'oil-masala', [['100 g', 100, 'g', 88, 82, 30]], 'f', ['masala', 'sabzi masala']),
  P('Everest Coriander Powder', 'Everest', 'oil-masala', [['100 g', 100, 'g', 40, 36, 45]], '', ['dhania powder', 'coriander']),

  // ── Snacks & Namkeen ─────────────────────────────────────────────────
  P('Haldiram\'s Aloo Bhujia', 'Haldiram\'s', 'snacks-namkeen', [['200 g', 200, 'g', 60, 55, 70], ['400 g', 400, 'g', 110, 99, 40]], 'bf', ['namkeen', 'bhujia', 'sev']),
  P('Haldiram\'s Navrattan Mixture', 'Haldiram\'s', 'snacks-namkeen', [['200 g', 200, 'g', 60, 55, 40]], '', ['namkeen', 'mixture']),
  P('Lay\'s India\'s Magic Masala Chips', 'Lay\'s', 'snacks-namkeen', [['50 g', 50, 'g', 20, 20, 100]], 'b', ['chips', 'wafers']),
  P('Kurkure Masala Munch', 'Kurkure', 'snacks-namkeen', [['90 g', 90, 'g', 20, 20, 90]], '', ['namkeen', 'snack']),
  P('Parle-G Gold Biscuits', 'Parle', 'snacks-namkeen', [['200 g', 200, 'g', 30, 28, 100]], 'bd', ['biscuit', 'glucose biscuit']),
  P('Britannia Good Day Cashew Cookies', 'Britannia', 'snacks-namkeen', [['200 g', 200, 'g', 50, 45, 60]], '', ['biscuit', 'cookies']),
  P('Sunfeast Dark Fantasy Choco Fills', 'Sunfeast', 'snacks-namkeen', [['75 g', 75, 'g', 40, 38, 50]], 'f', ['biscuit', 'cookies', 'chocolate']),
  P('Maggi 2-Minute Masala Noodles', 'Maggi', 'snacks-namkeen', [['70 g', 70, 'g', 15, 15, 150], ['Pack of 4 (280 g)', 280, 'g', 60, 56, 60], ['Pack of 12 (840 g)', 840, 'g', 180, 162, 25]], 'bdf', ['noodles', 'instant noodles', 'magi']),
  P('Cadbury Dairy Milk Silk', 'Cadbury', 'snacks-namkeen', [['60 g', 60, 'g', 90, 85, 50]], 'f', ['chocolate']),
  P('Bingo Mad Angles Achaari Masti', 'Bingo', 'snacks-namkeen', [['72 g', 72, 'g', 20, 20, 60]], '', ['chips', 'snack']),
  P('Haldiram\'s Soan Papdi', 'Haldiram\'s', 'snacks-namkeen', [['250 g', 250, 'g', 90, 78, 30]], '', ['sweets', 'mithai']),
  P('Kissan Fresh Tomato Ketchup', 'Kissan', 'snacks-namkeen', [['850 g', 850, 'g', 150, 129, 35]], 'd', ['sauce', 'ketchup']),

  // ── Beverages ────────────────────────────────────────────────────────
  P('Tata Tea Gold', 'Tata Tea', 'beverages', [['250 g', 250, 'g', 160, 145, 50], ['500 g', 500, 'g', 315, 279, 35]], 'bdf', ['chai', 'chai patti', 'tea']),
  P('Red Label Tea', 'Brooke Bond', 'beverages', [['500 g', 500, 'g', 290, 265, 35]], 'd', ['chai', 'tea']),
  P('Nescafe Classic Instant Coffee', 'Nescafe', 'beverages', [['50 g jar', 50, 'g', 190, 175, 40], ['100 g jar', 100, 'g', 370, 335, 20]], 'b', ['coffee', 'instant coffee']),
  P('Bru Instant Coffee', 'Bru', 'beverages', [['100 g', 100, 'g', 285, 255, 25]], '', ['coffee']),
  P('Bournvita Health Drink', 'Cadbury', 'beverages', [['500 g', 500, 'g', 255, 229, 30]], 'f', ['health drink', 'chocolate drink']),
  P('Real Fruit Power Mixed Fruit Juice', 'Real', 'beverages', [['1 litre', 1, 'l', 130, 110, 35]], '', ['juice', 'fruit juice']),
  P('Coca-Cola Soft Drink', 'Coca-Cola', 'beverages', [['750 ml', 750, 'ml', 40, 40, 60], ['2 litre', 2, 'l', 95, 90, 25]], 'b', ['cold drink', 'coke', 'soda']),
  P('Thums Up Soft Drink', 'Thums Up', 'beverages', [['750 ml', 750, 'ml', 40, 40, 50]], '', ['cold drink', 'soda']),
  P('Bisleri Mineral Water', 'Bisleri', 'beverages', [['1 litre', 1, 'l', 20, 20, 120]], 'd', ['pani', 'water']),
  P('Paper Boat Aam Panna', 'Paper Boat', 'beverages', [['200 ml', 200, 'ml', 30, 28, 40]], '', ['juice', 'aam panna']),
  P('Rooh Afza Sharbat', 'Hamdard', 'beverages', [['750 ml', 750, 'ml', 190, 175, 20]], '', ['sharbat', 'syrup']),

  // ── Personal Care ────────────────────────────────────────────────────
  P('Dettol Original Soap', 'Dettol', 'personal-care', [['Pack of 4 (75 g each)', 300, 'g', 200, 179, 40]], 'bd', ['soap', 'sabun', 'bath']),
  P('Lux Soft Glow Soap', 'Lux', 'personal-care', [['Pack of 3 (100 g each)', 300, 'g', 150, 132, 35]], '', ['soap', 'sabun']),
  P('Colgate Strong Teeth Toothpaste', 'Colgate', 'personal-care', [['200 g', 200, 'g', 125, 112, 60]], 'bd', ['toothpaste', 'manjan']),
  P('Clinic Plus Strong & Long Shampoo', 'Clinic Plus', 'personal-care', [['340 ml', 340, 'ml', 235, 199, 30]], '', ['shampoo', 'hair']),
  P('Head & Shoulders Anti-Dandruff Shampoo', 'Head & Shoulders', 'personal-care', [['180 ml', 180, 'ml', 210, 189, 25]], 'f', ['shampoo', 'dandruff']),
  P('Parachute Pure Coconut Oil', 'Parachute', 'personal-care', [['250 ml', 250, 'ml', 130, 118, 45]], 'b', ['nariyal tel', 'hair oil', 'coconut oil']),
  P('Nivea Soft Moisturising Cream', 'Nivea', 'personal-care', [['100 ml', 100, 'ml', 199, 179, 25]], '', ['cream', 'moisturiser', 'skin']),
  P('Gillette Guard Razor', 'Gillette', 'personal-care', [['1 razor + 1 cartridge', 1, 'piece', 30, 30, 40]], '', ['razor', 'shaving']),
  P('Whisper Choice Ultra Sanitary Pads', 'Whisper', 'personal-care', [['XL 20 pads', 20, 'piece', 190, 169, 30]], '', ['sanitary pads', 'napkin']),
  P('Himalaya Purifying Neem Face Wash', 'Himalaya', 'personal-care', [['150 ml', 150, 'ml', 220, 189, 30]], 'f', ['face wash', 'neem']),

  // ── Household Essentials ─────────────────────────────────────────────
  P('Surf Excel Easy Wash Detergent Powder', 'Surf Excel', 'household', [['1 kg', 1, 'kg', 150, 135, 40], ['3 kg', 3, 'kg', 430, 375, 15]], 'bd', ['detergent', 'washing powder']),
  P('Tide Plus Double Power Detergent', 'Tide', 'household', [['1 kg', 1, 'kg', 125, 110, 35]], '', ['detergent', 'washing powder']),
  P('Vim Dishwash Bar', 'Vim', 'household', [['Pack of 3 (200 g each)', 600, 'g', 60, 55, 60]], 'bd', ['bartan', 'dishwash', 'utensil']),
  P('Vim Lemon Dishwash Gel', 'Vim', 'household', [['500 ml', 500, 'ml', 120, 105, 30]], '', ['dishwash liquid', 'bartan']),
  P('Lizol Floral Floor Cleaner', 'Lizol', 'household', [['975 ml', 975, 'ml', 239, 209, 25]], 'f', ['floor cleaner', 'phenyl']),
  P('Harpic Power Plus Toilet Cleaner', 'Harpic', 'household', [['500 ml', 500, 'ml', 112, 99, 35]], '', ['toilet cleaner']),
  P('Good Knight Gold Flash Refill', 'Good Knight', 'household', [['45 ml', 45, 'ml', 95, 89, 40]], '', ['mosquito', 'machhar']),
  P('Scotch-Brite Scrub Pad', 'Scotch-Brite', 'household', [['Pack of 3', 3, 'piece', 60, 54, 50]], '', ['scrubber', 'bartan']),
  P('Garbage Bags Medium', 'Manshu Home', 'household', [['30 bags', 30, 'piece', 120, 95, 30]], '', ['dustbin bags', 'kachra']),
  P('Mangaldeep Agarbatti Sandal', 'Mangaldeep', 'household', [['Pack of 100 sticks', 100, 'piece', 65, 60, 40]], '', ['agarbatti', 'incense', 'pooja']),

  // ── Frozen Food ──────────────────────────────────────────────────────
  P('Safal Frozen Green Peas', 'Safal', 'frozen-food', [['500 g', 500, 'g', 115, 99, 30], ['1 kg', 1, 'kg', 220, 189, 15]], 'b', ['matar', 'frozen peas']),
  P('McCain French Fries', 'McCain', 'frozen-food', [['420 g', 420, 'g', 140, 125, 25]], 'f', ['fries', 'frozen snack']),
  P('McCain Aloo Tikki', 'McCain', 'frozen-food', [['400 g', 400, 'g', 145, 129, 20]], '', ['tikki', 'frozen snack']),
  P('Amul Vanilla Magic Ice Cream', 'Amul', 'frozen-food', [['1 litre tub', 1, 'l', 220, 199, 20]], 'f', ['ice cream']),
  P('Kwality Wall\'s Cornetto Double Chocolate', 'Kwality Wall\'s', 'frozen-food', [['105 ml', 105, 'ml', 50, 50, 30]], '', ['ice cream', 'cone']),
  P('ITC Master Chef Veg Burger Patty', 'ITC Master Chef', 'frozen-food', [['360 g', 360, 'g', 175, 155, 15]], '', ['patty', 'burger']),
  P('Sumeru Frozen Sweet Corn', 'Sumeru', 'frozen-food', [['500 g', 500, 'g', 120, 105, 20]], '', ['corn', 'bhutta']),
  P('Haldiram\'s Frozen Malabar Paratha', 'Haldiram\'s', 'frozen-food', [['5 pcs (400 g)', 400, 'g', 115, 105, 4]], '', ['paratha', 'ready to cook']),

  // ── Baby Care ────────────────────────────────────────────────────────
  P('Pampers All-round Protection Pants (M)', 'Pampers', 'baby-care', [['Medium 38 pcs', 38, 'piece', 899, 749, 15], ['Medium 76 pcs', 76, 'piece', 1699, 1399, 8]], 'b', ['diaper', 'nappy']),
  P('Huggies Wonder Pants (L)', 'Huggies', 'baby-care', [['Large 42 pcs', 42, 'piece', 999, 829, 10]], '', ['diaper', 'nappy']),
  P('Johnson\'s Baby Soap', 'Johnson\'s', 'baby-care', [['Pack of 3 (75 g each)', 225, 'g', 165, 149, 25]], '', ['baby soap']),
  P('Himalaya Gentle Baby Wipes', 'Himalaya', 'baby-care', [['72 wipes', 72, 'piece', 199, 175, 30]], 'f', ['wipes', 'baby wipes']),
  P('Cerelac Wheat Apple Baby Cereal', 'Nestle', 'baby-care', [['300 g', 300, 'g', 285, 270, 15]], '', ['baby food', 'cereal']),
  P('Johnson\'s Baby Oil', 'Johnson\'s', 'baby-care', [['200 ml', 200, 'ml', 245, 219, 0]], '', ['baby oil', 'massage oil']),
  P('Himalaya Baby Powder', 'Himalaya', 'baby-care', [['200 g', 200, 'g', 175, 155, 20]], '', ['baby powder', 'talc']),
  P('Dabur Lal Tail Baby Massage Oil', 'Dabur', 'baby-care', [['200 ml', 200, 'ml', 210, 189, 3]], '', ['massage oil', 'baby oil']),

  // ── Loose / Open Staples (Phase 2B) ──────────────────────────────────
  P('Loose Pure Sugar', 'Manshu Staples', 'oil-masala', [
    L('LOOSE', {
      baseUnit: 'g',
      displayUnit: 'kg',
      rate: { pricePaise: 5000, perQty: 1000 },
      mrpRate: { pricePaise: 5600, perQty: 1000 },
      minQty: 250,
      stepQty: 50,
      maxQty: 10000,
      presetQtys: [250, 500, 750, 1000, 2000, 5000],
      allowCustomQty: true,
    }, 50000, 'Loose (per kg)'),
  ], 'bdf', ['loose', 'sugar', 'cheeni', 'chini', 'shakkar'], 'Clean crystal sugar weighed fresh to your chosen quantity.', {
    imageKey: 'madhur-pure-sugar',
    searchKeywordsHi: ['चीनी', 'शक्कर', 'शकर'],
  }),
  P('Loose Toor Dal', 'Manshu Staples', 'atta-rice-dal', [
    L('LOOSE', {
      baseUnit: 'g',
      displayUnit: 'kg',
      rate: { pricePaise: 16000, perQty: 1000 },
      mrpRate: { pricePaise: 18000, perQty: 1000 },
      minQty: 250,
      stepQty: 50,
      maxQty: 10000,
      presetQtys: [250, 500, 750, 1000, 2000, 5000],
      allowCustomQty: true,
    }, 42500, 'Loose (per kg)'),
  ], 'df', ['loose', 'toor dal', 'arhar dal', 'tur dal', 'tuar', 'dal'], 'Unpolished farm-grade toor (arhar) dal weighed fresh to order.', {
    imageKey: 'tata-sampann-toor-dal',
    searchKeywordsHi: ['तूर', 'अरहर', 'तुअर', 'दाल'],
  }),
  P('Loose Moong Dal', 'Manshu Staples', 'atta-rice-dal', [
    L('LOOSE', {
      baseUnit: 'g',
      displayUnit: 'kg',
      rate: { pricePaise: 14000, perQty: 1000 },
      mrpRate: { pricePaise: 16000, perQty: 1000 },
      minQty: 250,
      stepQty: 50,
      maxQty: 10000,
      presetQtys: [250, 500, 750, 1000, 2000, 5000],
      allowCustomQty: true,
    }, 30000, 'Loose (per kg)'),
  ], 'd', ['loose', 'moong dal', 'mung', 'yellow dal', 'dal'], 'Fresh split yellow moong dal, cleaned and weighed to order.', {
    imageKey: 'tata-sampann-moong-dal',
    searchKeywordsHi: ['मूंग', 'मूँग', 'दाल'],
  }),
  P('Loose Sona Masoori Rice', 'Manshu Staples', 'atta-rice-dal', [
    L('LOOSE', {
      baseUnit: 'g',
      displayUnit: 'kg',
      rate: { pricePaise: 6800, perQty: 1000 },
      mrpRate: { pricePaise: 7800, perQty: 1000 },
      minQty: 250,
      stepQty: 250,
      maxQty: 25000,
      presetQtys: [250, 500, 750, 1000, 2000, 5000],
      allowCustomQty: true,
    }, 80000, 'Loose (per kg)'),
  ], 'bd', ['loose', 'rice', 'chawal', 'chaawal', 'chaval', 'sona masoori'], 'Aged Sona Masoori rice for daily meals, weighed fresh.', {
    imageKey: 'sona-masoori-rice',
    searchKeywordsHi: ['चावल', 'चाँवल'],
  }),
  P('Loose Basmati Rice', 'Manshu Staples', 'atta-rice-dal', [
    L('LOOSE', {
      baseUnit: 'g',
      displayUnit: 'kg',
      rate: { pricePaise: 12000, perQty: 1000 },
      mrpRate: { pricePaise: 14000, perQty: 1000 },
      minQty: 250,
      stepQty: 50,
      maxQty: 25000,
      presetQtys: [250, 500, 750, 1000, 2000, 5000],
      allowCustomQty: true,
    }, 40000, 'Loose (per kg)'),
  ], 'f', ['loose', 'basmati', 'rice', 'chawal'], 'Long-grain aromatic basmati rice weighed to your requirement.', {
    imageKey: 'india-gate-basmati-rice-classic',
    searchKeywordsHi: ['बासमती', 'चावल', 'चाँवल'],
  }),
  P('Loose Chakki Wheat Atta', 'Manshu Staples', 'atta-rice-dal', [
    L('LOOSE', {
      baseUnit: 'g',
      displayUnit: 'kg',
      rate: { pricePaise: 4200, perQty: 1000 },
      mrpRate: { pricePaise: 4800, perQty: 1000 },
      minQty: 500,
      stepQty: 250,
      maxQty: 25000,
      presetQtys: [500, 1000, 2000, 5000],
      allowCustomQty: true,
    }, 100000, 'Loose (per kg)'),
  ], 'bd', ['loose', 'atta', 'aata', 'wheat flour', 'gehun'], 'Freshly stone-ground MP wheat chakki atta, weighed to order.', {
    imageKey: 'aashirvaad-shudh-chakki-atta',
    searchKeywordsHi: ['आटा', 'गेहूँ', 'गेहूं', 'चक्की आटा'],
  }),
  P('Loose Besan (Gram Flour)', 'Manshu Staples', 'atta-rice-dal', [
    L('LOOSE', {
      baseUnit: 'g',
      displayUnit: 'kg',
      rate: { pricePaise: 11000, perQty: 1000 },
      mrpRate: { pricePaise: 12500, perQty: 1000 },
      minQty: 250,
      stepQty: 50,
      maxQty: 10000,
      presetQtys: [250, 500, 750, 1000, 2000],
      allowCustomQty: true,
    }, 20000, 'Loose (per kg)'),
  ], '', ['loose', 'besan', 'gram flour'], 'Fine chana besan milled fresh and weighed to your quantity.', {
    searchKeywordsHi: ['बेसन'],
  }),
  P('Loose Poha', 'Manshu Staples', 'atta-rice-dal', [
    L('LOOSE', {
      baseUnit: 'g',
      displayUnit: 'kg',
      rate: { pricePaise: 6000, perQty: 1000 },
      mrpRate: { pricePaise: 7000, perQty: 1000 },
      minQty: 250,
      stepQty: 50,
      maxQty: 5000,
      presetQtys: [250, 500, 1000, 2000],
      allowCustomQty: true,
    }, 1800, 'Loose (per kg)'),
  ], '', ['loose', 'poha', 'chivda', 'flattened rice'], 'Medium-flake poha for breakfast, weighed fresh.', {
    imageKey: 'poha-medium',
    searchKeywordsHi: ['पोहा', 'चिवड़ा'],
  }),
  P('Loose Kachi Ghani Mustard Oil', 'Manshu Staples', 'oil-masala', [
    L('LOOSE', {
      baseUnit: 'ml',
      displayUnit: 'l',
      rate: { pricePaise: 16000, perQty: 1000 },
      mrpRate: { pricePaise: 18000, perQty: 1000 },
      minQty: 250,
      stepQty: 50,
      maxQty: 10000,
      presetQtys: [250, 500, 750, 1000, 2000, 5000],
      allowCustomQty: true,
    }, 25000, 'Loose (per L)'),
  ], '', ['loose', 'mustard oil', 'sarson tel', 'tel', 'oil'], 'Pure cold-pressed mustard oil measured fresh in food-grade packs.', {
    imageKey: 'fortune-sunlite-refined-sunflower-oil',
    searchKeywordsHi: ['सरसों', 'तेल'],
  }),
];
