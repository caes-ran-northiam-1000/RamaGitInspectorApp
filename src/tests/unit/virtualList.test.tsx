import { render } from "@testing-library/react";
import { fireEvent, screen } from "@testing-library/dom";
import { describe, expect, it } from "vitest";
import { VirtualList } from "../../components/common/VirtualList";

describe("VirtualList", () => {
  it("mounts only a visible window and updates when scrolled", () => {
    const items = Array.from({ length: 100 }, (_, index) => `row-${index}`);
    render(<VirtualList items={items} itemHeight={30} height={60} overscan={1} label="History"
      renderItem={(item) => <span>{item}</span>} />);
    const list = screen.getByRole("list", { name: "History" });
    expect(screen.getAllByRole("listitem").length).toBeLessThan(10);
    fireEvent.scroll(list, { target: { scrollTop: 1200 } });
    expect(screen.getByText("row-40")).toBeInTheDocument();
  });
});
