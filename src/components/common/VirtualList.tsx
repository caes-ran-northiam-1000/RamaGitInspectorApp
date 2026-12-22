import { useMemo, useState, type ReactNode } from "react";

interface VirtualListProps<T> {
  items: T[];
  itemHeight: number;
  height: number;
  overscan?: number;
  label: string;
  renderItem: (item: T, index: number) => ReactNode;
}

/** Fixed-row virtual list: only the visible window and a small overscan are mounted. */
export function VirtualList<T>({ items, itemHeight, height, overscan = 6, label, renderItem }: VirtualListProps<T>) {
  const [scrollTop, setScrollTop] = useState(0);
  const maxScrollTop = Math.max(0, items.length * itemHeight - height);
  const boundedScrollTop = Math.min(scrollTop, maxScrollTop);
  const start = Math.max(0, Math.floor(boundedScrollTop / itemHeight) - overscan);
  const end = Math.min(items.length, Math.ceil((boundedScrollTop + height) / itemHeight) + overscan);
  const visible = useMemo(() => items.slice(start, end), [items, start, end]);

  return (
    <div
      role="list"
      aria-label={label}
      onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      style={{ height, overflowY: "auto", position: "relative", contain: "strict" }}
    >
      <div style={{ height: items.length * itemHeight, position: "relative" }}>
        {visible.map((item, offset) => {
          const index = start + offset;
          return (
            <div
              key={index}
              role="listitem"
              style={{ position: "absolute", left: 0, right: 0, top: index * itemHeight, height: itemHeight, overflow: "hidden" }}
            >
              {renderItem(item, index)}
            </div>
          );
        })}
      </div>
    </div>
  );
}
