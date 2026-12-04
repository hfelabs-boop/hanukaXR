// Sufganiyah styles: ready-made ones and "build your own" (coating + filling + decorations +
// drizzle). A style is only data - colours and a few numbers - so switching styles never
// changes the shaders that carve the bites.

export const COATINGS = ['sugar', 'milk', 'dark', 'white', 'pink', 'caramel', 'pistachio'] as const;
export const FILLINGS = ['jam', 'pistachio', 'nutella', 'vanilla', 'caramel'] as const;
export const TOPPINGS = ['sprinkles', 'pistachio', 'hazelnut', 'kadayif', 'gold', 'coconut'] as const;
export const DRIZZLES = ['none', 'white', 'chocolate', 'pistachio', 'gold'] as const;
export type Coating = (typeof COATINGS)[number];
export type Filling = (typeof FILLINGS)[number];
export type Topping = (typeof TOPPINGS)[number];
export type Drizzle = (typeof DRIZZLES)[number];

/** At most this many kinds of decoration on one sufganiyah */
export const MAX_TOPPINGS = 2;

export interface DonutRecipe {
  coating: Coating;
  filling: Filling;
  toppings: Topping[];
  /** Thin lines over a glaze (not shown on powdered sugar) */
  drizzle: Drizzle;
}

export const DONUT_STYLES = ['classic', 'dubai', 'nutella', 'royal', 'party', 'custom'] as const;
export type DonutStyle = (typeof DONUT_STYLES)[number];
export const DEFAULT_DONUT_STYLE: DonutStyle = 'classic';

export const PRESET_RECIPES: Record<Exclude<DonutStyle, 'custom'>, DonutRecipe> = {
  classic: { coating: 'sugar', filling: 'jam', toppings: [], drizzle: 'none' },
  // Dubai chocolate: milk chocolate, pistachio cream and crisp kadayif
  dubai: { coating: 'milk', filling: 'pistachio', toppings: ['kadayif', 'pistachio'], drizzle: 'pistachio' },
  nutella: { coating: 'dark', filling: 'nutella', toppings: ['hazelnut'], drizzle: 'white' },
  royal: { coating: 'white', filling: 'vanilla', toppings: ['gold'], drizzle: 'gold' },
  party: { coating: 'pink', filling: 'vanilla', toppings: ['sprinkles'], drizzle: 'none' },
};
export const DEFAULT_CUSTOM_RECIPE: DonutRecipe = { coating: 'caramel', filling: 'caramel', toppings: ['coconut'], drizzle: 'chocolate' };

export const recipeFor = (style: DonutStyle, custom: DonutRecipe): DonutRecipe => (style === 'custom' ? custom : PRESET_RECIPES[style]);

// ---- Looks ---------------------------------------------------------------------------------

/** Glaze colours (powdered sugar has its own layer) */
export const GLAZE_COLOR: Record<Exclude<Coating, 'sugar'>, string> = {
  milk: '#6f3d20',
  dark: '#2f1a10',
  white: '#f4ead9',
  pink: '#f08fb3',
  caramel: '#c88a3c',
  pistachio: '#a3bf58',
};
export const DRIZZLE_COLOR: Record<Exclude<Drizzle, 'none'>, string> = {
  white: '#fff5e4',
  chocolate: '#3b2012',
  pistachio: '#a6cb4f',
  gold: '#f0c02e',
};
/** Filling: colour inside the sufganiyah and of the dollop on top; how glossy it is */
export const FILLING_LOOK: Record<Filling, { color: string; roughness: number }> = {
  jam: { color: '#c42746', roughness: 0.07 },
  pistachio: { color: '#93b043', roughness: 0.42 },
  nutella: { color: '#5a2c14', roughness: 0.2 },
  vanilla: { color: '#f3d98f', roughness: 0.4 },
  caramel: { color: '#bd7429', roughness: 0.14 },
};
/** Colour shown for a decoration in the picker */
export const TOPPING_SWATCH: Record<Topping, string[]> = {
  sprinkles: ['#ef5350', '#ffee58', '#42a5f5', '#66bb6a', '#ffffff', '#ff8a65'],
  pistachio: ['#8fb23f', '#b5cc6a', '#6f9330'],
  hazelnut: ['#c79a63', '#a87540', '#e0bd8a'],
  kadayif: ['#e2b25c', '#cf9a40', '#f0c878'],
  gold: ['#f6c945', '#ffe08a'],
  coconut: ['#ffffff', '#f4efe4'],
};

// ---- Names -----------------------------------------------------------------------------------

type Lang = 'he' | 'en';
export const DONUT_LABELS: Record<Lang, {
  title: string;
  styles: Record<DonutStyle, string>;
  coating: string;
  filling: string;
  toppings: string;
  drizzle: string;
  toppingsHint: string;
  buildTitle: string;
  edit: string;
  done: string;
  cancel: string;
  restart: string;
  eat: string;
  coatings: Record<Coating, string>;
  fillings: Record<Filling, string>;
  toppingNames: Record<Topping, string>;
  drizzles: Record<Drizzle, string>;
}> = {
  he: {
    title: 'סגנון סופגנייה',
    styles: { classic: 'קלאסית', dubai: 'שוקולד דובאי', nutella: 'נוטלה', royal: 'מלכותית', party: 'חגיגה', custom: 'בנו בעצמכם' },
    coating: 'ציפוי',
    filling: 'מילוי',
    toppings: 'קישוטים',
    drizzle: 'זילוף',
    toppingsHint: 'עד שניים',
    buildTitle: 'בונים סופגנייה',
    edit: 'עריכה',
    done: 'אישור',
    cancel: 'ביטול',
    restart: 'אישור – סופגנייה חדשה',
    eat: 'קדימה לאכול!',
    coatings: { sugar: 'אבקת סוכר', milk: 'שוקולד חלב', dark: 'שוקולד מריר', white: 'שוקולד לבן', pink: 'זיגוג תות', caramel: 'קרמל', pistachio: 'פיסטוק' },
    fillings: { jam: 'ריבת תות', pistachio: 'קרם פיסטוק', nutella: 'נוטלה', vanilla: 'קרם וניל', caramel: 'ריבת חלב' },
    toppingNames: { sprinkles: 'סוכריות צבעוניות', pistachio: 'פיסטוק קצוץ', hazelnut: 'אגוזי לוז', kadayif: 'קדאיף', gold: 'פניני זהב', coconut: 'קוקוס' },
    drizzles: { none: 'בלי', white: 'שוקולד לבן', chocolate: 'שוקולד', pistachio: 'פיסטוק', gold: 'זהב' },
  },
  en: {
    title: 'Sufganiyah style',
    styles: { classic: 'Classic', dubai: 'Dubai chocolate', nutella: 'Nutella', royal: 'Royal', party: 'Party', custom: 'Build your own' },
    coating: 'Coating',
    filling: 'Filling',
    toppings: 'Decorations',
    drizzle: 'Drizzle',
    toppingsHint: 'up to two',
    buildTitle: 'Build your sufganiyah',
    edit: 'Edit',
    done: 'Done',
    cancel: 'Cancel',
    restart: 'Confirm – new sufganiyah',
    eat: 'Let’s eat!',
    coatings: { sugar: 'Powdered sugar', milk: 'Milk chocolate', dark: 'Dark chocolate', white: 'White chocolate', pink: 'Strawberry glaze', caramel: 'Caramel', pistachio: 'Pistachio' },
    fillings: { jam: 'Strawberry jam', pistachio: 'Pistachio cream', nutella: 'Nutella', vanilla: 'Vanilla cream', caramel: 'Dulce de leche' },
    toppingNames: { sprinkles: 'Sprinkles', pistachio: 'Chopped pistachio', hazelnut: 'Hazelnuts', kadayif: 'Kadayif', gold: 'Gold pearls', coconut: 'Coconut' },
    drizzles: { none: 'None', white: 'White chocolate', chocolate: 'Chocolate', pistachio: 'Pistachio', gold: 'Gold' },
  },
};

// ---- Remembering the choice ------------------------------------------------------------------

const STYLE_KEY = 'hanukkah-xr-donut-style';
const RECIPE_KEY = 'hanukkah-xr-donut-recipe';
const oneOf = <T extends string>(list: readonly T[], v: unknown): v is T => typeof v === 'string' && (list as readonly string[]).includes(v);

export const loadDonutStyle = (): DonutStyle => {
  try {
    const v = window.localStorage.getItem(STYLE_KEY);
    return oneOf(DONUT_STYLES, v) ? v : DEFAULT_DONUT_STYLE;
  } catch {
    return DEFAULT_DONUT_STYLE;
  }
};

export const loadCustomRecipe = (): DonutRecipe => {
  try {
    const v = JSON.parse(window.localStorage.getItem(RECIPE_KEY) || 'null');
    if (!v || !oneOf(COATINGS, v.coating) || !oneOf(FILLINGS, v.filling) || !oneOf(DRIZZLES, v.drizzle) || !Array.isArray(v.toppings)) return DEFAULT_CUSTOM_RECIPE;
    const toppings = v.toppings.filter((t: unknown) => oneOf(TOPPINGS, t)).slice(0, MAX_TOPPINGS) as Topping[];
    return { coating: v.coating, filling: v.filling, drizzle: v.drizzle, toppings };
  } catch {
    return DEFAULT_CUSTOM_RECIPE;
  }
};

export const saveDonutChoice = (style: DonutStyle, custom: DonutRecipe) => {
  try {
    window.localStorage.setItem(STYLE_KEY, style);
    window.localStorage.setItem(RECIPE_KEY, JSON.stringify(custom));
  } catch {
    // storage unavailable: the choice just is not remembered
  }
};
