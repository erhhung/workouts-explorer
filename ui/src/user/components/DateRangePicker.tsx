import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { DateRangePreference } from "../../common/api";
import { useDateFormat } from "../../common/components/DateFormat";
import { formatDateOnly } from "../../common/date";
import { LabeledDropdown, LabeledDropdownItem } from "../../common/components/LabeledDropdown";
import { DATE_RANGE_SHORTCUTS } from "../dateRanges";
import { RecentDateRangeItems } from "./RecentDateRanges";

export function DateRangePicker({
  range,
  recent,
  onSelect,
  onCustom,
}: {
  range: DateRangePreference;
  recent: string[];
  onSelect: (range: DateRangePreference) => void;
  onCustom: () => void;
}) {
  const dateFormat = useDateFormat();
  const explicit = /^(\d{4}-\d{2}-\d{2})\/(\d{4}-\d{2}-\d{2})$/.exec(range);
  const label =
    DATE_RANGE_SHORTCUTS.find(([value]) => value === range)?.[1] ??
    (explicit
      ? `${formatDateOnly(explicit[1], dateFormat)} to ${formatDateOnly(explicit[2], dateFormat)}`
      : "Last 30 days");
  return (
    <LabeledDropdown
      label="Date range"
      value={label}
      ariaLabel="Select date range"
      contentClassName="range-menu"
    >
      {DATE_RANGE_SHORTCUTS.map(([value, title]) => (
        <LabeledDropdownItem
          key={value}
          current={range === value}
          indicatorLabel="selected"
          onSelect={() => onSelect(value)}
          textValue={title}
        >
          {title}
        </LabeledDropdownItem>
      ))}
      <DropdownMenu.Separator />
      <LabeledDropdownItem
        current={Boolean(explicit)}
        indicatorLabel="selected"
        onSelect={onCustom}
        textValue="Custom..."
      >
        Custom...
      </LabeledDropdownItem>
      <RecentDateRangeItems ranges={recent} current={range} onSelect={onSelect} />
    </LabeledDropdown>
  );
}
