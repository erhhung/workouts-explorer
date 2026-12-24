import type { StatsGrouping } from "../../common/api";
import type { ConsistencyViewState } from "./consistencyState";
import { DEFAULT_CONSISTENCY_STATE } from "./consistencyState";
export const STATS_REPORTS = [
  { id: "consistency", title: "Consistency" },
  { id: "new-coverage", title: "New Coverage" },
] as const;
export type BucketField = "bucket" | "all-time" | "past-year";
export interface Sort<F extends string> {
  field: F;
  direction: "asc" | "desc";
}
export interface StatsViewState {
  activeReport: (typeof STATS_REPORTS)[number]["id"];
  consistency: ConsistencyViewState;
  newCoverage: { rangeKey?: string; groupBy: StatsGrouping; sort: Sort<BucketField>; page: number };
}
export const DEFAULT_STATS_STATE: StatsViewState = {
  activeReport: "consistency",
  consistency: DEFAULT_CONSISTENCY_STATE,
  newCoverage: { groupBy: "month", sort: { field: "bucket", direction: "desc" }, page: 1 },
};
