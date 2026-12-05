import { useCallback } from 'react';
import { useTranslation } from 'react-i18next';

// Unit words that appear in pack labels ("1 kg", "6 pcs", "1 pc (approx 500 g)")
const TOKENS = { kg: 'kg', g: 'g', gm: 'g', ml: 'ml', l: 'l', ltr: 'l', litre: 'litre', liter: 'litre', pc: 'piece', pcs: 'piece', piece: 'piece', pieces: 'piece', dozen: 'dozen', packet: 'packet', packets: 'packet', pack: 'pack' };
const HI_WORDS = { approx: 'लगभग', x: 'x' };

/** Shows admin pack labels in Hindi by translating the unit words only: "1 kg" → "1 किलो". */
export function useVariantLabel() {
  const { t, i18n } = useTranslation('units');
  const hi = i18n.language === 'hi';
  return useCallback(
    (label) => {
      if (!hi || !label) return label || '';
      return label.replace(/[A-Za-z]+/g, (word) => {
        const lower = word.toLowerCase();
        if (TOKENS[lower]) return t(TOKENS[lower]);
        return HI_WORDS[lower] || word;
      });
    },
    [hi, t],
  );
}
