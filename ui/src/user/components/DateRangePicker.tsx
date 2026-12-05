import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import type { DateRangePreference } from "../../common/api";
import { useDateFormat } from "../../common/components/DateFormat";
import { formatDateOnly } from "../../common/date";
import { FIELD_POPUP_OFFSET } from "../../common/popupGeometry";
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
    <DropdownMenu.Root>
      <DropdownMenu.Trigger className="range-trigger" aria-label="Select date range">
        <span>Date range</span>
        <strong>{label}</strong>
        <span aria-hidden="true">v</span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content
          className="menu-content range-menu"
          align="start"
          sideOffset={FIELD_POPUP_OFFSET}
          avoidCollisions={false}
          collisionPadding={12}
        >
          {DATE_RANGE_SHORTCUTS.map(([value, title]) => (
            <DropdownMenu.Item key={value} onSelect={() => onSelect(value)}>
              {title}
              {range === value && <span aria-label="selected">&#10003;</span>}
            </DropdownMenu.Item>
          ))}
          <DropdownMenu.Separator />
          <DropdownMenu.Item onSelect={onCustom}>
            Custom...{explicit && <span aria-label="selected">&#10003;</span>}
          </DropdownMenu.Item>
          <RecentDateRangeItems ranges={recent} current={range} onSelect={onSelect} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}
