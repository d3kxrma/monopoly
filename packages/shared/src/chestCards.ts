import rawCards from '../../../packs/default/chestCards.json';
import type { GameCard, LocalizedText } from './types';

interface RawCard extends Omit<GameCard, 'message'> {
  id?: string;
  text: LocalizedText;
}

const plainText = (value: LocalizedText): string => (
  typeof value === 'string' ? value : (value.uk ?? Object.values(value)[0] ?? '')
);

const chestCards: GameCard[] = (rawCards as RawCard[]).map(raw => ({
  ...raw,
  message: raw.id ?? plainText(raw.text),
}));

export default chestCards;
