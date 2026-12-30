import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { Fragment, type RefObject } from "react";
import { LabeledDropdown, LabeledDropdownItem } from "./LabeledDropdown";

export type SectionNavigationItem = {
  value: string;
  label: string;
  disabled?: boolean;
  group?: string;
};

export function sectionNavigationGroups(items: readonly SectionNavigationItem[]) {
  const groups: { label?: string; items: SectionNavigationItem[] }[] = [];
  for (const item of items) {
    if (!groups.length || groups[groups.length - 1].label !== item.group)
      groups.push({ label: item.group, items: [] });
    groups[groups.length - 1].items.push(item);
  }
  return groups;
}

export function SectionNavigationSelect({
  title,
  items,
  value,
  onSelect,
  triggerRef,
  onReturnFocus,
}: {
  title: string;
  items: readonly SectionNavigationItem[];
  value?: string;
  onSelect: (value: string) => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  onReturnFocus: () => void;
}) {
  const option = (item: SectionNavigationItem) => (
    <LabeledDropdownItem
      key={item.value}
      disabled={item.disabled}
      current={item.value === value}
      currentPage
      textValue={item.label}
      onSelect={() => onSelect(item.value)}
    >
      {item.label}
    </LabeledDropdownItem>
  );
  return (
    <LabeledDropdown
      label={title}
      value={items.find((item) => item.value === value)?.label ?? ""}
      triggerRef={triggerRef}
      onReturnFocus={onReturnFocus}
      triggerClassName="section-navigation-trigger"
      contentClassName="section-navigation-options"
      avoidCollisions
    >
      {sectionNavigationGroups(items).map((group, index) =>
        group.label ? (
          <DropdownMenu.Group key={index} aria-label={group.label}>
            <DropdownMenu.Label className="section-navigation-group-label">
              {group.label}
            </DropdownMenu.Label>
            {group.items.map(option)}
          </DropdownMenu.Group>
        ) : (
          <Fragment key={index}>{group.items.map(option)}</Fragment>
        ),
      )}
    </LabeledDropdown>
  );
}
