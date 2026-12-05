/**
 * Standard full-color vector grocery & category icons (BigBasket-style flat grocery iconography).
 * Used cleanly across CategoryNav, PictureCategoryTiles, Admin Categories, and ProductImage fallbacks.
 */

const wrap = (body) => ({ className = 'h-6 w-6', strokeWidth: _strokeWidth, ...props }) => (
  <svg viewBox="0 0 48 48" fill="none" aria-hidden="true" className={className} {...props}>
    {body}
  </svg>
);

export const VegetablesIcon = wrap(
  <>
    <path d="M10 25h28l-3 15a3 3 0 0 1-3 2H16a3 3 0 0 1-3-2l-3-15Z" fill="#7C5230" />
    <path d="M8 23a2 2 0 0 1 2-2h28a2 2 0 1 1 0 4H10a2 2 0 0 1-2-2Z" fill="#A06B3E" />
    <circle cx="17" cy="17" r="6" fill="#E53935" />
    <path d="M16 10l2 3-3 1 1-4Z" fill="#2E7D32" />
    <path d="M27 8c3 2 5 7 3 13H22c-1-6 1-11 5-13Z" fill="#FB8C00" />
    <path d="M26 5c2 2 2 4 1 6-2-1-3-3-1-6Zm4 1c2 0 3 2 2 4-2 0-3-2-2-4Z" fill="#43A047" />
    <circle cx="33" cy="17" r="5" fill="#43A047" />
  </>,
);

export const PotatoIcon = wrap(
  <>
    <path
      d="M11 26c-2-7 3-14 11-15 8-1 16 4 17 12 1 8-5 15-14 15-8 0-12-5-14-12Z"
      fill="#C9945C"
      stroke="#8D5E32"
      strokeWidth="2"
    />
    <ellipse cx="19" cy="19" rx="3" ry="1.8" transform="rotate(-18 19 19)" fill="#E3B986" />
    <circle cx="29" cy="21" r="1.4" fill="#8D5E32" />
    <circle cx="22" cy="29" r="1.3" fill="#8D5E32" />
    <circle cx="31" cy="29" r="1.1" fill="#8D5E32" />
  </>,
);

export const OnionIcon = wrap(
  <>
    <path d="M24 6c1 3 3 5 3 7h-6c0-2 2-4 3-7Z" fill="#6A1B9A" />
    <path
      d="M24 12c9 2 14 9 14 17 0 7-6 12-14 12S10 36 10 29c0-8 5-15 14-17Z"
      fill="#AD427B"
      stroke="#7B2252"
      strokeWidth="2"
    />
    <path d="M24 13c-5 4-7 10-7 17 0 5 3 9 7 11" stroke="#E89EC4" strokeWidth="2" strokeLinecap="round" />
    <path d="M24 13c5 4 7 10 7 17 0 5-3 9-7 11" stroke="#E89EC4" strokeWidth="2" strokeLinecap="round" />
    <path d="M21 41l1 3m2-3v4m3-4-1 3" stroke="#8D6E63" strokeWidth="1.8" strokeLinecap="round" />
  </>,
);

export const TomatoIcon = wrap(
  <>
    <circle cx="24" cy="26" r="14" fill="#E53935" stroke="#B71C1C" strokeWidth="2" />
    <path d="M17 19c2-2 5-3 7-3" stroke="#FF8A80" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M24 8l2 5 6-2-4 4 4 3-6-1-2 4-2-4-6 1 4-3-4-4 6 2 2-5Z" fill="#2E7D32" />
  </>,
);

export const LemonIcon = wrap(
  <>
    <path
      d="M12 31c-3-6 0-14 7-18 6-4 14-3 18 2 3 5 1 13-6 18-7 5-15 4-19-2Z"
      fill="#FDD835"
      stroke="#C6A700"
      strokeWidth="2"
    />
    <path d="M33 13c3-4 7-4 9-1-2 3-6 4-9 1Z" fill="#43A047" />
    <circle cx="19" cy="21" r="1.1" fill="#F9A825" />
    <circle cx="24" cy="26" r="1.1" fill="#F9A825" />
    <circle cx="28" cy="20" r="1.1" fill="#F9A825" />
  </>,
);

export const CarrotIcon = wrap(
  <>
    <path d="M29 10c1-4 4-6 7-5-1 3-3 5-7 5Zm-3 1c-2-3-1-6 2-7 1 3 0 5-2 7Zm5 3c3-2 6-1 7 2-3 1-5 0-7-2Z" fill="#2E7D32" />
    <path
      d="M25 14c4-2 9 2 8 7L17 39c-2 2-5 1-6-1s-1-4 1-6l13-18Z"
      fill="#FB8C00"
      stroke="#E65100"
      strokeWidth="2"
    />
    <path d="M21 20l4 3m-8 4l3 2" stroke="#FFE0B2" strokeWidth="2" strokeLinecap="round" />
  </>,
);

export const ChilliIcon = wrap(
  <>
    <path d="M31 11c2-3 5-4 7-3" stroke="#5D4037" strokeWidth="2.5" strokeLinecap="round" />
    <path
      d="M32 13c4 2 4 8 1 14-4 8-12 12-20 11 5-3 10-8 12-15 1-5 3-9 7-10Z"
      fill="#43A047"
      stroke="#1B5E20"
      strokeWidth="2"
    />
  </>,
);

export const CorianderIcon = wrap(
  <>
    <path d="M24 39V22" stroke="#2E7D32" strokeWidth="2.8" strokeLinecap="round" />
    <circle cx="17" cy="20" r="6" fill="#4CAF50" />
    <circle cx="31" cy="20" r="6" fill="#43A047" />
    <circle cx="24" cy="14" r="7" fill="#66BB6A" />
    <path d="M20 35l4 5 4-5" stroke="#1B5E20" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </>,
);

export const GingerIcon = wrap(
  <>
    <path
      d="M12 29c-2-4 1-9 6-9 2 0 3 1 5 1 2-5 7-9 12-6 4 2 3 8 0 11 3 3 2 9-3 10-4 1-6-1-9-1-4 2-9 0-11-6Z"
      fill="#D7A86E"
      stroke="#8D6E48"
      strokeWidth="2"
    />
    <path d="M18 27h6m4-5 3 2" stroke="#8D6E48" strokeWidth="1.6" strokeLinecap="round" />
  </>,
);

export const CauliflowerIcon = wrap(
  <>
    <path d="M11 28c-2 5 1 11 7 12h12c6-1 9-7 7-12-3 2-6 3-13 3s-10-1-13-3Z" fill="#43A047" stroke="#2E7D32" strokeWidth="2" />
    <circle cx="18" cy="20" r="6" fill="#F5F5F0" stroke="#CBD5C0" strokeWidth="1.8" />
    <circle cx="30" cy="20" r="6" fill="#F5F5F0" stroke="#CBD5C0" strokeWidth="1.8" />
    <circle cx="24" cy="15" r="7" fill="#FFFFFF" stroke="#CBD5C0" strokeWidth="1.8" />
    <circle cx="24" cy="23" r="6" fill="#FFFFFF" stroke="#CBD5C0" strokeWidth="1.8" />
  </>,
);

export const PeasIcon = wrap(
  <>
    <path
      d="M10 31c6-10 17-17 28-18-1 11-9 21-20 24-4 1-8-2-8-6Z"
      fill="#43A047"
      stroke="#1B5E20"
      strokeWidth="2"
    />
    <circle cx="19" cy="28" r="3.2" fill="#A5D6A7" />
    <circle cx="26" cy="24" r="3.2" fill="#A5D6A7" />
    <circle cx="32" cy="19" r="2.8" fill="#A5D6A7" />
  </>,
);

export const AppleIcon = wrap(
  <>
    <path d="M24 12c0-3 2-6 5-7" stroke="#5D4037" strokeWidth="2.4" strokeLinecap="round" />
    <path d="M25 11c2-4 7-4 9-1-2 3-6 4-9 1Z" fill="#43A047" />
    <path
      d="M24 14c-4-2-11 0-12 7-1 8 4 17 9 18 2 .5 3-.8 3-.8s1 1.3 3 .8c5-1 10-10 9-18-1-7-8-9-12-7Z"
      fill="#E53935"
      stroke="#B71C1C"
      strokeWidth="2"
    />
    <path d="M16 20c0-2 2-4 4-4" stroke="#FFCDD2" strokeWidth="2" strokeLinecap="round" />
  </>,
);

export const MilkIcon = wrap(
  <>
    <path d="M18 8h12l2 6v24a2 2 0 0 1-2 2H18a2 2 0 0 1-2-2V14l2-6Z" fill="#E3F2FD" stroke="#1976D2" strokeWidth="2" />
    <rect x="18" y="6" width="12" height="4" rx="1.5" fill="#1976D2" />
    <rect x="16" y="20" width="16" height="11" fill="#42A5F5" />
    <circle cx="24" cy="25.5" r="3" fill="#FFFFFF" />
  </>,
);

export const ButterPaneerIcon = wrap(
  <>
    <rect x="9" y="22" width="30" height="14" rx="4" fill="#FFF8E1" stroke="#F9A825" strokeWidth="2" />
    <rect x="14" y="13" width="20" height="11" rx="2" fill="#FDD835" stroke="#F57F17" strokeWidth="2" />
  </>,
);

export const BreadIcon = wrap(
  <>
    <path
      d="M12 19c-2-6 4-11 12-11s14 5 12 11l-1 17a3 3 0 0 1-3 3H16a3 3 0 0 1-3-3l-1-17Z"
      fill="#F5CBA7"
      stroke="#A0522D"
      strokeWidth="2"
    />
    <path d="M12 19c-2-6 4-11 12-11s14 5 12 11" stroke="#8D4925" strokeWidth="3" strokeLinecap="round" />
  </>,
);

export const EggsIcon = wrap(
  <>
    <rect x="8" y="26" width="32" height="12" rx="4" fill="#D7CCC8" stroke="#8D6E63" strokeWidth="2" />
    <ellipse cx="16" cy="23" rx="5.5" ry="7.5" fill="#FFFDF7" stroke="#BCAAA4" strokeWidth="1.8" />
    <ellipse cx="24" cy="21" rx="5.5" ry="7.5" fill="#FFF8E7" stroke="#BCAAA4" strokeWidth="1.8" />
    <ellipse cx="32" cy="23" rx="5.5" ry="7.5" fill="#FFFDF7" stroke="#BCAAA4" strokeWidth="1.8" />
  </>,
);

export const WheatStaplesIcon = wrap(
  <>
    <path d="M13 18h22l3 18a4 4 0 0 1-4 4H14a4 4 0 0 1-4-4l3-18Z" fill="#EED9B7" stroke="#8D6E3E" strokeWidth="2" />
    <path d="M17 18l-2-6h18l-2 6" fill="#DFC08E" stroke="#8D6E3E" strokeWidth="2" strokeLinejoin="round" />
    <path d="M15 18h18" stroke="#A67C52" strokeWidth="2.4" />
    <path d="M24 23v12m0-9l4-3m-4 7l4-3m-4-1l-4-3m4 7l-4-3" stroke="#B7791F" strokeWidth="2" strokeLinecap="round" />
  </>,
);

export const RiceIcon = wrap(
  <>
    <path d="M12 24c1-6 6-10 12-10s11 4 12 10H12Z" fill="#FFFFFF" stroke="#90A4AE" strokeWidth="2" />
    <path d="M9 24h30c-1 9-7 14-15 14S10 33 9 24Z" fill="#5D4037" />
    <circle cx="19" cy="20" r="1.2" fill="#CFD8DC" />
    <circle cx="25" cy="18" r="1.2" fill="#CFD8DC" />
    <circle cx="29" cy="21" r="1.2" fill="#CFD8DC" />
  </>,
);

export const DalIcon = wrap(
  <>
    <path d="M11 23c2-5 7-8 13-8s11 3 13 8H11Z" fill="#F9A825" />
    <path d="M9 23h30c-1 9-7 15-15 15S10 32 9 23Z" fill="#2E7D32" />
    <circle cx="18" cy="20" r="1.6" fill="#FFE082" />
    <circle cx="24" cy="19" r="1.6" fill="#FB8C00" />
    <circle cx="29" cy="20" r="1.6" fill="#FFE082" />
  </>,
);

export const OilDropletIcon = wrap(
  <>
    <rect x="19" y="7" width="10" height="5" rx="1.5" fill="#F57F17" />
    <path
      d="M19 12h10l4 7v17a4 4 0 0 1-4 4H19a4 4 0 0 1-4-4V19l4-7Z"
      fill="#FFD54F"
      stroke="#E65100"
      strokeWidth="2"
    />
    <path d="M24 21c3 3.5 5 6 5 8.5a5 5 0 0 1-10 0c0-2.5 2-5 5-8.5Z" fill="#FB8C00" />
  </>,
);

export const MasalaIcon = wrap(
  <>
    <path d="M12 22c3-5 8-8 12-8s9 3 12 8H12Z" fill="#D84315" />
    <path d="M9 22h30c-1 9-7 15-15 15S10 31 9 22Z" fill="#8D6E63" />
    <circle cx="19" cy="19" r="1.4" fill="#FFCA28" />
    <circle cx="26" cy="18" r="1.4" fill="#FF8A65" />
  </>,
);

export const SugarSaltIcon = wrap(
  <>
    <rect x="15" y="13" width="18" height="26" rx="4" fill="#F5F7FA" stroke="#78909C" strokeWidth="2" />
    <rect x="17" y="8" width="14" height="5" rx="1.5" fill="#546E7A" />
    <rect x="19" y="21" width="10" height="9" rx="2" fill="#B0BEC5" />
  </>,
);

export const CookieSnacksIcon = wrap(
  <>
    <rect x="11" y="9" width="20" height="28" rx="3" fill="#FF7043" stroke="#BF360C" strokeWidth="2" />
    <circle cx="21" cy="21" r="6" fill="#FFD54F" />
    <circle cx="31" cy="30" r="8" fill="#D4A373" stroke="#8D5B2B" strokeWidth="2" />
    <circle cx="29" cy="28" r="1.2" fill="#5D4037" />
    <circle cx="34" cy="31" r="1.2" fill="#5D4037" />
    <circle cx="30" cy="33" r="1.2" fill="#5D4037" />
  </>,
);

export const NoodlesIcon = wrap(
  <>
    <path d="M11 23h26c-1 9-6 15-13 15s-12-6-13-15Z" fill="#E53935" />
    <path d="M15 23c1-4 4-6 9-6s8 2 9 6" stroke="#FDD835" strokeWidth="3.5" strokeLinecap="round" />
    <path d="M18 11l10 10M24 9l8 12" stroke="#8D6E63" strokeWidth="2" strokeLinecap="round" />
  </>,
);

export const ChocolateIcon = wrap(
  <>
    <rect x="13" y="8" width="22" height="32" rx="3" fill="#5D4037" stroke="#3E2723" strokeWidth="2" />
    <path d="M12 22h24v16a2 2 0 0 1-2 2H14a2 2 0 0 1-2-2V22Z" fill="#7E57C2" />
    <path d="M24 8v14M13 15h22" stroke="#3E2723" strokeWidth="2" />
  </>,
);

export const BeveragesIcon = wrap(
  <>
    <path d="M11 20h20v9a9 9 0 0 1-9 9h-2a9 9 0 0 1-9-9v-9Z" fill="#FFFFFF" stroke="#0277BD" strokeWidth="2" />
    <path d="M31 22h4a3 3 0 0 1 0 6h-4" stroke="#0277BD" strokeWidth="2" strokeLinecap="round" />
    <path d="M13 24h16" stroke="#8D4925" strokeWidth="3" />
    <path d="M17 15c0-3 2-4 2-6m5 6c0-3 2-4 2-6" stroke="#90A4AE" strokeWidth="2" strokeLinecap="round" />
  </>,
);

export const DrinkBottleIcon = wrap(
  <>
    <rect x="20" y="6" width="8" height="4" rx="1" fill="#0288D1" />
    <path
      d="M20 10h8l3 7v20a3 3 0 0 1-3 3h-8a3 3 0 0 1-3-3V17l3-7Z"
      fill="#81D4FA"
      stroke="#0277BD"
      strokeWidth="2"
    />
    <rect x="17" y="21" width="14" height="8" fill="#0288D1" />
  </>,
);

export const PersonalCareIcon = wrap(
  <>
    <path d="M24 8v5m-4-5h7" stroke="#7B1FA2" strokeWidth="2.5" strokeLinecap="round" />
    <rect x="15" y="13" width="18" height="26" rx="5" fill="#E1BEE7" stroke="#7B1FA2" strokeWidth="2" />
    <circle cx="24" cy="25" r="4" fill="#FFFFFF" />
    <circle cx="36" cy="14" r="2.5" fill="#F48FB1" />
    <circle cx="11" cy="18" r="2" fill="#CE93D8" />
  </>,
);

export const CleaningIcon = wrap(
  <>
    <path d="M20 9h10l3 4H25v4" stroke="#1565C0" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
    <path
      d="M18 17h12l4 8v12a3 3 0 0 1-3 3H17a3 3 0 0 1-3-3V25l4-8Z"
      fill="#90CAF9"
      stroke="#1565C0"
      strokeWidth="2"
    />
    <path d="M36 12l1.5 3 3 1.5-3 1.5-1.5 3-1.5-3-3-1.5 3-1.5 1.5-3Z" fill="#FDD835" />
  </>,
);

export const FrozenIcon = wrap(
  <>
    <circle cx="24" cy="24" r="15" fill="#E0F7FA" stroke="#00838F" strokeWidth="2" />
    <path d="M24 12v24M12 24h24M15.5 15.5l17 17M32.5 15.5l-17 17" stroke="#0097A7" strokeWidth="2.4" strokeLinecap="round" />
  </>,
);

export const BabyCareIcon = wrap(
  <>
    <circle cx="24" cy="25" r="13" fill="#FCE4EC" stroke="#C2185B" strokeWidth="2" />
    <path d="M24 12c0-2 2-4 4-3" stroke="#C2185B" strokeWidth="2" strokeLinecap="round" />
    <circle cx="19.5" cy="24" r="1.8" fill="#880E4F" />
    <circle cx="28.5" cy="24" r="1.8" fill="#880E4F" />
    <path d="M20 29c2.5 2.5 5.5 2.5 8 0" stroke="#C2185B" strokeWidth="2" strokeLinecap="round" />
  </>,
);

export const ShoppingBasketIcon = wrap(
  <>
    <path d="M16 20l5-9m11 9-5-9" stroke="#1B5E20" strokeWidth="2.6" strokeLinecap="round" />
    <path d="M9 20h30l-3 17a3 3 0 0 1-3 3H15a3 3 0 0 1-3-3L9 20Z" fill="#43A047" stroke="#1B5E20" strokeWidth="2" />
    <path d="M7 20h34" stroke="#1B5E20" strokeWidth="3" strokeLinecap="round" />
    <path d="M19 26v8m5-8v8m5-8v8" stroke="#A5D6A7" strokeWidth="2" strokeLinecap="round" />
  </>,
);

export const GROCERY_ICONS = {
  // Standard Category Names (plus legacy Lucide icon names kept compatible)
  Vegetables: VegetablesIcon,
  FruitsVegetables: VegetablesIcon,
  Apple: AppleIcon,
  Milk: MilkIcon,
  Dairy: MilkIcon,
  Wheat: WheatStaplesIcon,
  Staples: WheatStaplesIcon,
  Droplet: OilDropletIcon,
  OilMasala: OilDropletIcon,
  Cookie: CookieSnacksIcon,
  Snacks: CookieSnacksIcon,
  CupSoda: BeveragesIcon,
  Beverages: BeveragesIcon,
  Sparkles: PersonalCareIcon,
  PersonalCare: PersonalCareIcon,
  SprayCan: CleaningIcon,
  Cleaning: CleaningIcon,
  Snowflake: FrozenIcon,
  Frozen: FrozenIcon,
  Baby: BabyCareIcon,
  BabyCare: BabyCareIcon,
  ShoppingBasket: ShoppingBasketIcon,
  // Product-level standard icons
  Potato: PotatoIcon,
  Onion: OnionIcon,
  Tomato: TomatoIcon,
  Lemon: LemonIcon,
  Carrot: CarrotIcon,
  Chilli: ChilliIcon,
  Coriander: CorianderIcon,
  Ginger: GingerIcon,
  Cauliflower: CauliflowerIcon,
  Peas: PeasIcon,
  ButterPaneer: ButterPaneerIcon,
  Bread: BreadIcon,
  Eggs: EggsIcon,
  Atta: WheatStaplesIcon,
  Rice: RiceIcon,
  Dal: DalIcon,
  Oil: OilDropletIcon,
  Masala: MasalaIcon,
  SugarSalt: SugarSaltIcon,
  Chips: CookieSnacksIcon,
  Biscuit: CookieSnacksIcon,
  Noodles: NoodlesIcon,
  Chocolate: ChocolateIcon,
  TeaCoffee: BeveragesIcon,
  DrinkBottle: DrinkBottleIcon,
};

export const CATEGORY_ICON_CHOICES = [
  'Vegetables',
  'Milk',
  'Wheat',
  'Droplet',
  'Cookie',
  'CupSoda',
  'Sparkles',
  'SprayCan',
  'Snowflake',
  'Baby',
  'ShoppingBasket',
];

const PRODUCT_MATCHERS = [
  [/\b(potato|potatoes|aloo|batata)\b|आलू/i, 'Potato'],
  [/\b(onion|onions|pyaz|pyaaz|kanda)\b|प्याज|प्याज़/i, 'Onion'],
  [/\b(tomato|tomatoes|tamatar)\b|टमाटर/i, 'Tomato'],
  [/\b(lemon|lemons|lime|nimbu|nibu)\b|नींबू/i, 'Lemon'],
  [/\b(carrot|carrots|gajar)\b|गाजर/i, 'Carrot'],
  [/\b(chilli|chili|chillies|mirch|mirchi)\b|मिर्च/i, 'Chilli'],
  [/\b(coriander|dhania|dhaniya|spinach|palak|methi|mint|pudina|curry leaf|greens)\b|धनिया|पालक/i, 'Coriander'],
  [/\b(ginger|adrak|garlic|lehsun|lahsun)\b|अदरक|लहसुन/i, 'Ginger'],
  [/\b(cauliflower|cabbage|gobhi|gobi|broccoli|patta)\b|गोभी/i, 'Cauliflower'],
  [/\b(peas|matar|beans|bhindi|okra|capsicum|cucumber|lauki|brinjal|vegetable|sabzi)\b|मटर|भिंडी|सब्जी|सब्ज़ी/i, 'Peas'],
  [/\b(apple|seb)\b|सेब/i, 'Apple'],
  [/\b(egg|eggs|anda|ande)\b|अंडा|अंडे/i, 'Eggs'],
  [/\b(bread|bun|pav|rusk|bakery|toast)\b|ब्रेड|पाव/i, 'Bread'],
  [/\b(butter|paneer|cheese|curd|dahi|yogurt|makhan|malai)\b|मक्खन|पनीर|दही|चीज़/i, 'ButterPaneer'],
  [/\b(milk|doodh|dudh|buttermilk|chaas|lassi)\b|दूध|छाछ/i, 'Milk'],
  [/\b(dal|daal|toor|moong|chana|masoor|urad|rajma|pulse|lentil)\b|दाल|राजमा|चना/i, 'Dal'],
  [/\b(rice|basmati|sona masoori|chawal|poha)\b|चावल|पोहा/i, 'Rice'],
  [/\b(atta|flour|maida|besan|sooji|rava|dalia|wheat|oats)\b|आटा|बेसन|सूजी/i, 'Atta'],
  [/\b(ghee|oil|sunflower|mustard|groundnut|soyabean|refine)\b|तेल|घी/i, 'Oil'],
  [/\b(sugar|chini|jaggery|gud|salt|namak)\b|चीनी|नमक|गुड़/i, 'SugarSalt'],
  [/\b(masala|turmeric|haldi|jeera|cumin|garam|spice|pepper|coriander powder)\b|मसाला|हल्दी|जीरा/i, 'Masala'],
  [/\b(noodle|noodles|maggi|pasta|vermicelli)\b|नूडल्स|मैगी/i, 'Noodles'],
  [/\b(chocolate|dairy milk|silk|cadbury|cocoa|candy)\b|चॉकलेट/i, 'Chocolate'],
  [/\b(chips|lays|kurkure|bhujia|namkeen|biscuit|cookies|cookie|snack)\b|चिप्स|नमकीन|बिस्किट/i, 'Chips'],
  [/\b(tea|chai|coffee|nescafe|bru|bournvita|horlicks)\b|चाय|कॉफ़ी/i, 'TeaCoffee'],
  [/\b(cola|coca|thums|pepsi|sprite|water|bisleri|juice|soda|drink)\b|पानी|जूस/i, 'DrinkBottle'],
  [/\b(soap|dettol|shampoo|cream|nivea|toothpaste|colgate|brush|razor|lotion|facewash)\b|साबुन|शैम्पू|पेस्ट/i, 'PersonalCare'],
  [/\b(detergent|surf|vim|dishwash|scrub|cleaner|harpic|lizol|phenyl|mop|broom)\b|सर्फ़|सफ़ाई/i, 'Cleaning'],
  [/\b(frozen|fries|tikki|ice cream)\b|फ्रोज़न/i, 'Frozen'],
  [/\b(baby|diaper|pampers|wipes|cerelac)\b|डायपर|बेबी/i, 'BabyCare'],
];

/** Picks a product-specific standard icon when product lacks a photo, falling back cleanly to category icon. */
export function resolveProductFallbackIcon(label = '', categoryIcon = 'ShoppingBasket') {
  const text = String(label || '').trim();
  if (text) {
    for (const [pattern, iconName] of PRODUCT_MATCHERS) {
      if (pattern.test(text)) return iconName;
    }
  }
  return categoryIcon || 'ShoppingBasket';
}
