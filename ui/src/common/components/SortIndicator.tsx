import { TriangleIcon } from "./TriangleIcon";

export function SortIndicator({ direction }: { direction?: "asc" | "desc" }) {
  return (
    <span className="sort-indicator" data-direction={direction ?? "none"} aria-hidden="true">
      {direction !== "desc" && <TriangleIcon direction="up" />}
      {direction !== "asc" && <TriangleIcon direction="down" />}
    </span>
  );
}
