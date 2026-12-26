const NEW_MOON = Date.UTC(2000, 0, 6, 18, 14);
const DAYS_BETWEEN = 29.530588;

/** How far the moon is from one new moon to the next: 0 is new, 0.5 is full. */
export function moonPhase(date: Date) {
  const days = (date.getTime() - NEW_MOON) / 86_400_000;
  const phase = (days / DAYS_BETWEEN) % 1;
  return phase < 0 ? phase + 1 : phase;
}
