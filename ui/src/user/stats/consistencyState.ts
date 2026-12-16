import type { ConsistencyGrouping } from "../../common/api";
import type { ConsistencyChartId } from "./consistency";
export interface ConsistencyViewState {
  groupBy: ConsistencyGrouping;
  closed: ConsistencyChartId[];
  typeFilterScope?: string;
  typeFilters?: Partial<Record<ConsistencyChartId, string[]>>;
}
export const DEFAULT_CONSISTENCY_STATE: ConsistencyViewState = { groupBy: "week", closed: [] };
