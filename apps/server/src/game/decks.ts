import type { GameCard, LoadedPack } from '@monopoly/shared';

export type DeckType = 'chance' | 'chest';

export interface GameDecks {
  chance: GameCard[];
  chest: GameCard[];
}

// Fisher-Yates shuffle returning a new array.
export const shuffleCards = (cards: GameCard[], rng: () => number = Math.random): GameCard[] => {
  const copy = [...cards];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
};

export const createDecks = (pack: LoadedPack, rng: () => number = Math.random): GameDecks => ({
  chance: shuffleCards(pack.chanceCards, rng),
  chest: shuffleCards(pack.chestCards, rng),
});

// Draw the top card from the specified deck. Regular cards are immediately
// returned to the bottom; "Get Out of Jail Free" cards stay out of the deck
// until the holder uses them (or goes bankrupt to the Bank).
export const drawCard = (decks: GameDecks, deckType: DeckType, pack: LoadedPack): GameCard => {
  const deck = decks[deckType];
  if (deck.length === 0) {
    const source = deckType === 'chance' ? pack.chanceCards : pack.chestCards;
    deck.push(...shuffleCards(source));
  }
  const card = deck.shift()!;
  if (!card.getOutOfJailFree) {
    deck.push(card);
  }
  return card;
};

// Return a "Get Out of Jail Free" card to the bottom of its originating deck.
export const returnJailCardToDeck = (
  decks: GameDecks | undefined,
  deckType: DeckType,
  pack: LoadedPack,
): void => {
  if (!decks) return;
  const source = deckType === 'chance' ? pack.chanceCards : pack.chestCards;
  const jailCard = source.find((c) => c.getOutOfJailFree);
  if (jailCard) {
    decks[deckType].push(jailCard);
  }
};
