/**
 * Class and ascendancy art for the dashboard's character card: the round
 * paintings the passive tree shows behind each class and ascendancy. They
 * are the game's art, so the app bundles none of it: the page loads the
 * sheets that Path of Building (PoE2) publishes, one per class, when it
 * needs them.
 */

/** Path of Building's tree data for game version 1.0 (one webp sheet per class). */
export const CLASS_ART_BASE =
  'https://raw.githubusercontent.com/PathOfBuildingCommunity/PathOfBuilding-PoE2/dev/src/TreeData/1_0/';

export interface ClassArt {
  /** The class's art sheet. */
  url: string;
  /** Sheet size in cells. */
  cols: number;
  rows: number;
  /** This class's or ascendancy's cell, from 0. */
  col: number;
  row: number;
}

/**
 * Cells of each sheet, from the AscendancyBackground sprites in PoB's
 * TreeData/1_0/tree.lua (1500 px squares): the class itself is cell 0,
 * then its ascendancies in the tree's order. The witch sheet is 3 wide.
 */
const SHEETS: Record<string, { cols: number; rows: number; names: Record<number, string> }> = {
  witch: { cols: 3, rows: 2, names: { 0: 'Witch', 1: 'Infernalist', 2: 'Blood Mage', 3: 'Lich', 4: 'Abyssal Lich' } },
  ranger: { cols: 2, rows: 2, names: { 0: 'Ranger', 1: 'Deadeye', 3: 'Pathfinder' } },
  duelist: { cols: 2, rows: 2, names: { 0: 'Duelist', 1: 'Master at Arms', 2: 'Knight' } },
  shadow: { cols: 2, rows: 2, names: { 0: 'Shadow', 1: 'Assassin', 2: 'Infiltrator' } },
  warrior: { cols: 2, rows: 2, names: { 0: 'Warrior', 1: 'Titan', 2: 'Warbringer', 3: 'Smith of Kitava' } },
  sorceress: {
    cols: 2,
    rows: 2,
    names: { 0: 'Sorceress', 1: 'Stormweaver', 2: 'Chronomancer', 3: 'Disciple of Varashta' },
  },
  huntress: { cols: 2, rows: 2, names: { 0: 'Huntress', 1: 'Amazon', 2: 'Spirit Walker', 3: 'Ritualist' } },
  mercenary: {
    cols: 2,
    rows: 2,
    names: { 0: 'Mercenary', 1: 'Tactician', 2: 'Witchhunter', 3: 'Gemling Legionnaire' },
  },
  monk: { cols: 2, rows: 2, names: { 0: 'Monk', 1: 'Martial Artist', 2: 'Invoker', 3: 'Acolyte of Chayula' } },
  druid: { cols: 2, rows: 2, names: { 0: 'Druid', 1: 'Oracle', 2: 'Shaman' } },
};

const BY_NAME = new Map<string, ClassArt>();
for (const [sheet, { cols, rows, names }] of Object.entries(SHEETS)) {
  for (const [cell, name] of Object.entries(names)) {
    const i = Number(cell);
    BY_NAME.set(name.toLowerCase(), {
      url: `${CLASS_ART_BASE}background-${sheet}.webp`,
      cols,
      rows,
      col: i % cols,
      row: Math.floor(i / cols),
    });
  }
}

/** The art for a class or ascendancy as the log names it ("Infiltrator", "Shadow"), if known. */
export function classArt(name: string | undefined): ClassArt | undefined {
  return name ? BY_NAME.get(name.trim().toLowerCase()) : undefined;
}

/**
 * CSS background-size and background-position that show just this art's
 * cell of its sheet. A zoom above 1 crops in on the cell's middle (the
 * paintings have a dark rim, and a small portrait reads better closer in).
 */
export function classArtCss(art: ClassArt, zoom = 1): { size: string; position: string } {
  // Percent positions: p% puts the point p% across the image p% across the box.
  const pos = (cell: number, cells: number) => {
    const scale = cells * zoom; // image size in box widths
    if (scale === 1) return 0;
    const centre = (cell + 0.5) / cells; // the cell's middle, as a fraction of the image
    return round(((0.5 - centre * scale) / (1 - scale)) * 100);
  };
  return {
    size: `${round(art.cols * zoom * 100)}% ${round(art.rows * zoom * 100)}%`,
    position: `${pos(art.col, art.cols)}% ${pos(art.row, art.rows)}%`,
  };
}

const round = (n: number) => Math.round(n * 100) / 100;
