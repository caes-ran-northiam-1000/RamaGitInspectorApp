/**
 * Lane assignment for a commit graph, one row per commit in log order (newest first).
 * Each row gets the lane its commit sits in, and the lanes that pass through it, so a
 * renderer can draw the branch structure without a full graph library.
 */

export interface GraphInput {
  sha: string;
  parents: string[];
}

export interface GraphRow {
  lane: number;
  /** Lanes that carry a line past this row (excluding the row's own lane). */
  passing: number[];
  /** Lanes that the commit's parents occupy after this row. */
  parentLanes: number[];
}

export interface GraphLayout {
  rows: GraphRow[];
  width: number;
}

export function layoutLanes(commits: GraphInput[]): GraphLayout {
  const lanes: (string | null)[] = [];
  let width = 0;
  const rows: GraphRow[] = [];

  for (const commit of commits) {
    let lane = lanes.indexOf(commit.sha);
    if (lane === -1) {
      lane = lanes.indexOf(null);
      if (lane === -1) {
        lanes.push(null);
        lane = lanes.length - 1;
      }
    }

    // Other lanes waiting for this commit converge here, so they close.
    for (let k = 0; k < lanes.length; k++) {
      if (k !== lane && lanes[k] === commit.sha) lanes[k] = null;
    }

    const passing = lanes
      .map((sha, k) => (sha !== null && k !== lane ? k : -1))
      .filter((k) => k !== -1);

    const parentLanes: number[] = [];
    if (commit.parents.length === 0) {
      lanes[lane] = null;
    } else {
      lanes[lane] = commit.parents[0];
      parentLanes.push(lane);
      for (const parent of commit.parents.slice(1)) {
        let existing = lanes.indexOf(parent);
        if (existing === -1) {
          existing = lanes.indexOf(null);
          if (existing === -1) {
            lanes.push(null);
            existing = lanes.length - 1;
          }
          lanes[existing] = parent;
        }
        parentLanes.push(existing);
      }
    }

    while (lanes.length > 0 && lanes[lanes.length - 1] === null) lanes.pop();
    width = Math.max(width, lanes.length, lane + 1);
    rows.push({ lane, passing, parentLanes });
  }

  return { rows, width };
}
