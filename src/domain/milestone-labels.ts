// Labels named like milestones (`M1`, `milestone 12`), as the conversion offer reads them; the same
// rule as `private.milestone_number` in the database: ASCII spaces, tabs and digits only, and ties
// in code-point order, so both sides agree.

/** The number a label named like a milestone carries, or null. */
export function milestoneNumber(name: string): number | null {
  const match = /^[ \t]*(?:m|milestone)[ \t]*([0-9]{1,6})[ \t]*$/i.exec(name);
  return match?.[1] === undefined ? null : Number(match[1]);
}

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

type Named = { id: string; name: string };

/** The labels named like milestones, in the order the conversion makes them: number, then name. */
export function milestoneLabels<L extends Named>(labels: L[]): L[] {
  return labels
    .flatMap((label) => {
      const n = milestoneNumber(label.name);
      return n === null ? [] : [{ label, n }];
    })
    .toSorted(
      (a, b) =>
        a.n - b.n || compare(a.label.name.toLowerCase(), b.label.name.toLowerCase()) || compare(a.label.id, b.label.id),
    )
    .map((x) => x.label);
}

/** The offer shows in a workspace with no milestone and at least two labels named like milestones. */
export function offerLabels<L extends Named>(labels: L[], milestoneCount: number): L[] {
  if (milestoneCount > 0) return [];
  const found = milestoneLabels(labels);
  return found.length >= 2 ? found : [];
}

type CarryingCard = { id: string; title: string; labelIds: string[] };

/**
 * What converting `chosen` (label ids, in conversion order) does to cards: how many cards carry
 * each label, and the cards carrying several, each with the label whose milestone it takes.
 */
export function conversionEffect(chosen: string[], cards: CarryingCard[]) {
  const counts = new Map(chosen.map((id) => [id, 0]));
  const shared: { card: CarryingCard; label: string }[] = [];
  for (const card of cards) {
    const carried = chosen.filter((id) => card.labelIds.includes(id));
    const first = carried[0];
    if (first === undefined) continue;
    for (const id of carried) counts.set(id, (counts.get(id) ?? 0) + 1);
    if (carried.length > 1) shared.push({ card, label: first });
  }
  return { counts, shared };
}
