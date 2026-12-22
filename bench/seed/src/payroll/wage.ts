// Wage for one pay line, in centavos.
export function computeWage(days: number, dailyRateCentavos: number): number {
  const pesosPerDay = dailyRateCentavos / 100;
  const pesos = pesosPerDay * days;
  return Math.floor(pesos * 100);
}
