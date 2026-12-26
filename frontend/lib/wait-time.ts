function pluralRu(value: number, one: string, few: string, many: string): string {
  if (value % 10 === 1 && value % 100 !== 11) return one;
  if (value % 10 >= 2 && value % 10 <= 4 && (value % 100 < 12 || value % 100 > 14)) return few;
  return many;
}

/** Например: 45 → «45 секунд», 60 → «1 минуту», 939 → «16 минут». */
export function formatWaitTime(seconds: number): string {
  const total = Math.max(1, Math.ceil(seconds));
  if (total < 60) {
    return `${total} ${pluralRu(total, "секунду", "секунды", "секунд")}`;
  }
  const minutes = Math.ceil(total / 60);
  return `${minutes} ${pluralRu(minutes, "минуту", "минуты", "минут")}`;
}
