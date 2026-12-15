import { describe, expect, it } from "vitest";
import { layoutLanes } from "../../utils/graphLanes";

describe("layoutLanes", () => {
  it("keeps a linear history in one lane", () => {
    const { rows, width } = layoutLanes([
      { sha: "c", parents: ["b"] },
      { sha: "b", parents: ["a"] },
      { sha: "a", parents: [] },
    ]);
    expect(rows.map((r) => r.lane)).toEqual([0, 0, 0]);
    expect(width).toBe(1);
  });

  it("opens a second lane for a merge and closes it when the branches meet", () => {
    // m merges t into main; t and main both descend from base.
    const { rows, width } = layoutLanes([
      { sha: "m", parents: ["main1", "t1"] },
      { sha: "t1", parents: ["base"] },
      { sha: "main1", parents: ["base"] },
      { sha: "base", parents: [] },
    ]);
    expect(width).toBe(2);
    expect(rows[0].parentLanes.length).toBe(2);
    expect(rows[1].lane).toBe(1);
    expect(rows[2].lane).toBe(0);
    expect(rows[3].lane).toBe(0);
    // Nothing should still be waiting for `base` after it is placed.
    expect(rows[3].passing).toEqual([]);
  });

  it("handles an empty log", () => {
    expect(layoutLanes([])).toEqual({ rows: [], width: 0 });
  });
});
