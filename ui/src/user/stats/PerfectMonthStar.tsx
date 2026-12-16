import { useId, type ComponentPropsWithoutRef } from "react";

export function PerfectMonthStar(
  props: Omit<ComponentPropsWithoutRef<"svg">, "children" | "viewBox">,
) {
  const id = `perfect-month-${useId().replace(/:/g, "")}`;
  return (
    <svg {...props} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={id} x1="10%" y1="0%" x2="90%" y2="100%">
          <stop offset="0" stopColor="#fff6b0" />
          <stop offset="0.35" stopColor="#ffdf5c" />
          <stop offset="0.65" stopColor="#f7ca45" />
          <stop offset="1" stopColor="#c47e0c" />
        </linearGradient>
        <linearGradient id={`${id}-edge`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0" stopColor="#ffe99a" />
          <stop offset="1" stopColor="#b97710" />
        </linearGradient>
      </defs>
      <path
        d="M12 1.5 15.1 8 22.4 9 17.1 14.2 18.5 20.2Q18.85 21.65 17.5 21.15L12 18.2 6.5 21.15Q5.15 21.65 5.5 20.2L6.9 14.2 1.6 9 8.9 8Z"
        fill={`url(#${id})`}
        stroke={`url(#${id}-edge)`}
        strokeWidth="0.75"
        strokeLinejoin="round"
      />
    </svg>
  );
}
