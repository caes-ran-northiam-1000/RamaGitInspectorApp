/** Word-level diff for a removed line and its replacement, so the changed words stand out. */

export interface Segment {
  text: string;
  changed: boolean;
}

/** Splits into words, whitespace runs and single punctuation marks. Concatenating the tokens gives back the input. */
export function tokenize(line: string): string[] {
  return line.match(/\s+|\w+|[^\w\s]/g) ?? [];
}

/** Above this many token pairs the cost grows too much, so the whole line is marked changed. */
const MAX_CELLS = 250_000;

/** Returns the old and new line as segments, with unchanged runs merged. */
export function diffWords(oldLine: string, newLine: string): { old: Segment[]; new: Segment[] } {
  const a = tokenize(oldLine);
  const b = tokenize(newLine);
  if (a.length * b.length > MAX_CELLS) {
    return { old: [{ text: oldLine, changed: true }], new: [{ text: newLine, changed: true }] };
  }

  // Longest common subsequence table, computed from the end so it can be walked forward.
  const n = a.length;
  const m = b.length;
  const lcs: Uint32Array[] = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }

  const oldMark: boolean[] = new Array(n).fill(true);
  const newMark: boolean[] = new Array(m).fill(true);
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      oldMark[i] = false;
      newMark[j] = false;
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) {
      i++;
    } else {
      j++;
    }
  }

  return { old: merge(a, oldMark), new: merge(b, newMark) };
}

function merge(tokens: string[], marks: boolean[]): Segment[] {
  const out: Segment[] = [];
  tokens.forEach((text, k) => {
    const changed = marks[k];
    const last = out[out.length - 1];
    if (last && last.changed === changed) last.text += text;
    else out.push({ text, changed });
  });
  return out;
}
