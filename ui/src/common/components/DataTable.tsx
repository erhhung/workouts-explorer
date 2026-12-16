import {
  useRef,
  useImperativeHandle,
  type ComponentPropsWithRef,
  type ReactNode,
  type Ref,
} from "react";
import { useTableColumns } from "../useTableColumns";
import type { TableColumnOptions } from "../tableColumns";
import * as Dialog from "./Dialog";

export function DataTable({
  className = "",
  fixedRows = false,
  pinnedColumns,
  fitContentColumns,
  fixedColumnWidths,
  ref,
  ...props
}: ComponentPropsWithRef<"table"> & TableColumnOptions & { fixedRows?: boolean }) {
  const table = useRef<HTMLTableElement>(null);
  useImperativeHandle(ref, () => table.current!, []);
  useTableColumns(table, { pinnedColumns, fitContentColumns, fixedColumnWidths });
  return (
    <table
      {...props}
      ref={table}
      className={`data-table${fixedRows ? " data-table--fixed-rows" : ""}${className ? ` ${className}` : ""}`}
    />
  );
}

export function TableCaption({
  title,
  id,
  headingRef,
  level = 2,
  className = "",
  children,
}: {
  title: ReactNode;
  id?: string;
  headingRef?: Ref<HTMLHeadingElement>;
  level?: 2 | 3;
  className?: string;
  children?: ReactNode;
}) {
  const Heading = level === 3 ? "h3" : "h2";
  return (
    <div className={`section-line table-caption${className ? ` ${className}` : ""}`}>
      <Heading id={id} ref={headingRef} tabIndex={-1}>
        {title}
      </Heading>
      {children}
    </div>
  );
}

export function TableFooter({
  flush = false,
  fullWidthNavigation = false,
  className = "",
  ...props
}: ComponentPropsWithRef<"footer"> & { flush?: boolean; fullWidthNavigation?: boolean }) {
  return (
    <footer
      {...props}
      className={`table-footer${flush ? " table-footer--flush" : ""}${fullWidthNavigation ? " table-footer--full-navigation" : ""}${className ? ` ${className}` : ""}`}
    />
  );
}

export function TableEmptyMessage({ className = "", ...props }: ComponentPropsWithRef<"p">) {
  return (
    <p
      role="status"
      {...props}
      className={`table-empty-message${className ? ` ${className}` : ""}`}
    />
  );
}

export function TableDialogContent({
  className = "",
  ...props
}: ComponentPropsWithRef<typeof Dialog.Content>) {
  return (
    <Dialog.Content {...props} className={`table-dialog${className ? ` ${className}` : ""}`} />
  );
}
