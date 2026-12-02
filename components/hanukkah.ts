// Which Hanukkah candle is lit tonight, from today's date (any year).
//
// Hanukkah candles are lit in the evening: the first candle on the evening of 24 Kislev
// (the eve of 25 Kislev), and one more each evening for eight evenings. So on the civil date
// whose (daytime) Hebrew date is 24 Kislev, tonight's candle is the first; the next day the
// second, and so on. Outside those eight days there is no "tonight's candle".

const hebrewDayMonth = (date: Date): { day: number; month: string } | null => {
  try {
    const parts = new Intl.DateTimeFormat('en-u-ca-hebrew', { day: 'numeric', month: 'long' }).formatToParts(date);
    const day = Number(parts.find((p) => p.type === 'day')?.value);
    const month = parts.find((p) => p.type === 'month')?.value ?? '';
    return Number.isFinite(day) ? { day, month } : null;
  } catch {
    return null; // no Hebrew calendar support in this browser
  }
};

/** Tonight's Hanukkah candle (1-8) for the given local date, or null outside Hanukkah. */
export const hanukkahCandleTonight = (today: Date = new Date()): number | null => {
  for (let daysAgo = 0; daysAgo < 8; daysAgo++) {
    // local noon, so time zones and daylight saving never shift the day
    const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - daysAgo, 12);
    const h = hebrewDayMonth(d);
    if (h && h.month === 'Kislev' && h.day === 24) return daysAgo + 1;
  }
  return null;
};

/**
 * Today's date for the game: normally the device's date; `?date=YYYY-MM-DD` in the URL
 * overrides it (handy for trying a particular night).
 */
export const gameToday = (): Date => {
  const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('date') : null;
  const m = q && /^(\d{4})-(\d{2})-(\d{2})$/.exec(q);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12) : new Date();
};
