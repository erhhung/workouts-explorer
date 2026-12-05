import { useId, type ComponentPropsWithRef } from "react";

export function SearchField({
  label,
  wrapperClassName = "",
  id,
  ...props
}: Omit<ComponentPropsWithRef<"input">, "type"> & { label: string; wrapperClassName?: string }) {
  const generated = useId(),
    inputId = id ?? generated;
  return (
    <label
      className={`search-field${wrapperClassName ? ` ${wrapperClassName}` : ""}`}
      htmlFor={inputId}
    >
      <span className="visually-hidden">{label}</span>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <circle cx="11" cy="11" r="7" />
        <path d="m16 16 5 5" />
      </svg>
      <input {...props} id={inputId} type="search" />
    </label>
  );
}
