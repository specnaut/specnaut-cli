/**
 * The candidate whose `phase` is nearest to `stem`, or `null` when none is
 * reasonably close. Candidates come in the order ties go to.
 *
 * **Why prefix-or-two-edits and not a bare distance threshold** (settled on
 * #622): `planning` → `plan` is four edits, and any threshold wide enough to
 * admit it would propose unrelated short phases for every short typo. A prefix
 * either way catches the too-long and too-short names; two edits catch
 * transpositions and slips (`reveiw` → `review`).
 */
export function nearestPhase<T extends { readonly phase: string }>(
  candidates: ReadonlyArray<T>,
  stem: string,
): T | null {
  const name = stem.toLowerCase();
  if (name === "") return null;

  const prefix = candidates.find((c) => name.startsWith(c.phase) || c.phase.startsWith(name));
  if (prefix) return prefix;

  let best: T | null = null;
  let bestDistance = 3;
  for (const c of candidates) {
    const d = levenshtein(name, c.phase);
    if (d < bestDistance) {
      best = c;
      bestDistance = d;
    }
  }
  return best;
}

function levenshtein(a: string, b: string): number {
  let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      const substitution = previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1);
      current[j] = Math.min(previous[j] + 1, current[j - 1] + 1, substitution);
    }
    previous = current;
  }
  return previous[b.length];
}
