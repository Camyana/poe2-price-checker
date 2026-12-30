/**
 * Five Temple Consoles that players reported to the planner at
 * https://github.com/HonorCodes/a-temple-solver, with a card picked up: what
 * stood where, and the squares the game lit up for it. "F4 path 0111": the
 * sides a Path opens on, SIDES order; a room's number is its tier.
 */
export const CONSOLES = [
  {
    card: 'smithy',
    rooms: `A1 reward-tablet, B1 reward-currency, F1 access, H2 commander 2, I2 garrison 3, B3 architect, D3 golem, E3 path, H3 garrison 3, I3 armoury,
      E4 path, F4 path 0111, G4 path, H4 path, A5 reward-currency, E5 path, H5 smithy 3, I5 golem, A6 reward-tablet, E6 path, H6 armoury 2,
      C7 reward-tablet, E7 path, C8 thaumaturge, D8 corruption 2, E8 path, F8 vault, I8 reward-extract, A9 reward-socketable, E9 path,
      G9 reward-tablet`,
    lit: 'C3 D2 D4 D5 D6 D7 D9 E2 F3 F5 F6 F7 F9 G3 G5 I4 I6',
  },
  {
    card: 'synthflesh',
    rooms: `B2 access, E2 transcendent 2, F2 synthflesh 2, F3 surgeon 2, H3 architect, F4 path 1011, F5 path 1011, F6 path 1010, F7 path, G7 armoury,
      E8 path, F8 path 1101, D9 garrison, E9 path`,
    lit: 'C9 D8 E3 E4 E5 E6 E7 F9 G3 G4 G5 G6 G8',
  },
  {
    card: 'golem',
    rooms: `D2 alchemy 2, E2 armoury 2, H2 architect, E3 garrison 3, F3 commander, E4 path, E5 path 1011, E6 path, E7 path, C8 smithy 3, D8 golem,
      E8 path, F8 vault, E9 path`,
    lit: 'D4 D5 D6 D7 D9 F4 F5 F6 F7 F9',
  },
  {
    card: 'synthflesh',
    rooms: `C1 garrison 2, D1 commander 2, I1 alchemy, C2 commander 3, D2 garrison 4, E2 armoury, G2 architect, I2 armoury 2, A3 garrison 2,
      B3 commander 3, C3 garrison 2, E3 garrison 3, F3 commander 2, G3 garrison 4, H3 commander 3, I3 garrison 3, B4 garrison 2, E4 commander,
      F4 alchemy 2, G4 armoury 2, B5 commander, E5 golem 2, F5 thaumaturge, G5 legion 4, C6 synthflesh 2, D6 transcendent 3, E6 path,
      F6 corruption 2, G6 spymaster 3, C7 surgeon 2, E7 path, F7 generator, G7 legion 4, H7 golem, E8 path, F8 golem 3, G8 armoury 2, H8 smithy 2,
      E9 path`,
    lit: 'B7 C8 D7 D8 D9 F9',
  },
  {
    card: 'synthflesh',
    rooms: `H1 reward-tablet, D3 smithy, E3 armoury 2, H3 architect, D4 commander 3, E4 garrison 3, C5 sacrificial, D5 garrison 3, B6 garrison 2,
      C6 corruption 2, D6 path, F6 legion 3, G6 armoury, A7 garrison 2, B7 commander 3, C7 alchemy 2, D7 path 1101, E7 path, F7 spymaster,
      G7 legion 3, B8 garrison 3, C8 armoury 2, E8 path, F8 golem 2, D9 generator, E9 path, F9 vault`,
    lit: 'D8 E6',
  },
] as const;
