import type { ComponentPropsWithoutRef } from "react";
import { DataTable } from "../../common/components/DataTable";

export function RoadCoverageTable(props: ComponentPropsWithoutRef<typeof DataTable>) {
  return <DataTable {...props} pinnedColumns={{ left: [0, 1, 2] }} />;
}
