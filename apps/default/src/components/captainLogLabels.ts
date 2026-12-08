/** "Passenger count, Musician name and Crew" - only the items that are actually missing. */
export function missingLabels(items: { label: string; key: string }[]): string {
  const names = items.map((item) => (item.key === 'pax' ? 'Passenger count' : item.label));
  if (names.length <= 1) return names.join('');
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}
