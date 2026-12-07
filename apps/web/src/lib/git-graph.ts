import type { GitCommitSummary } from "@academy/contracts";

/** Lanes of a history graph: per commit its column, and the lines through the row. */
export interface GraphRow {
  col: number;
  before: (string | null)[];
  after: (string | null)[];
}

export function graphRows(commits: GitCommitSummary[]): GraphRow[] {
  let lanes: (string | null)[] = [];
  return commits.map((c) => {
    // What comes down from the rows above; a branch tip starts its lane here, with nothing above it.
    const before = [...lanes];
    let col = lanes.indexOf(c.sha);
    if (col < 0) {
      col = lanes.indexOf(null);
      if (col < 0) col = lanes.length;
      lanes[col] = c.sha;
    }
    // Other lanes that waited for this commit end here; its first parent goes on in its column.
    lanes = lanes.map((l, i) => (l === c.sha && i !== col ? null : l));
    lanes[col] = c.parents[0] ?? null;
    for (const p of c.parents.slice(1))
      if (!lanes.includes(p)) {
        const free = lanes.indexOf(null);
        if (free >= 0) lanes[free] = p;
        else lanes.push(p);
      }
    while (lanes.length && lanes[lanes.length - 1] === null) lanes.pop();
    return { col, before, after: [...lanes] };
  });
}
