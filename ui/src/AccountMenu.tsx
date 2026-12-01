import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import * as Dialog from "./Dialog";
import { useEffect, useState, type RefObject } from "react";
import type { Profile, Preferences } from "./api";
import { buildInfo } from "./buildInfo";
import { formatEnglishDate } from "./date";

export function Mark({ compact = false }: { compact?: boolean }) {
  return (
    <div className={compact ? "mark mark--compact" : "mark"} aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
  );
}

export function AccountMenu({
  profile,
  theme,
  triggerRef,
  onPreferences,
  onResetPassword,
  onDataSources,
  onSwitchTheme,
  onAbout,
  onSignout,
  signingOut,
}: {
  profile: Profile;
  theme: Preferences["theme"];
  triggerRef: RefObject<HTMLButtonElement | null>;
  onPreferences: () => void;
  onResetPassword?: () => void;
  onDataSources?: () => void;
  onSwitchTheme: () => void;
  onAbout: () => void;
  onSignout: () => void;
  signingOut: boolean;
}) {
  const [avatarFailed, setAvatarFailed] = useState(false);
  const [previousName, setPreviousName] = useState(profile.fullName);
  const [avatarRevision, setAvatarRevision] = useState(0);
  if (previousName !== profile.fullName) {
    setPreviousName(profile.fullName);
    setAvatarRevision((value) => value + 1);
  }
  const url = profile.avatarUrl ?? "/api/me/avatar";
  const avatar = `${url}?v=2&identity=${encodeURIComponent(profile.id)}&imageOnly=true${avatarRevision ? `&revision=${avatarRevision}` : ""}`;
  useEffect(() => setAvatarFailed(false), [avatar]);
  const initials =
    profile.fullName
      .split(/\s+/)
      .map((part) => part[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() || profile.username.slice(0, 2).toUpperCase();
  return (
    <DropdownMenu.Root>
      <DropdownMenu.Trigger
        ref={triggerRef}
        className="avatar-trigger"
        aria-label={`Open account menu for ${profile.fullName}`}
      >
        <span className="avatar">
          <span className={`avatar-visual${avatarFailed ? "" : " avatar-visual--image"}`}>
            {!avatarFailed && <img src={avatar} alt="" onError={() => setAvatarFailed(true)} />}
            <span>{initials}</span>
          </span>
        </span>
        <span className="avatar-name">{profile.fullName}</span>
        <span className="menu-chevron" aria-hidden="true">
          v
        </span>
      </DropdownMenu.Trigger>
      <DropdownMenu.Portal>
        <DropdownMenu.Content className="menu-content" align="end" sideOffset={10}>
          <DropdownMenu.Label className="account-menu-label">
            @{profile.username}
          </DropdownMenu.Label>
          <DropdownMenu.Separator />
          <DropdownMenu.Item onSelect={onPreferences}>Preferences</DropdownMenu.Item>
          {onDataSources && (
            <DropdownMenu.Item onSelect={onDataSources}>Data Sources</DropdownMenu.Item>
          )}
          {onResetPassword && (
            <DropdownMenu.Item onSelect={onResetPassword}>Reset password</DropdownMenu.Item>
          )}
          <DropdownMenu.Item onSelect={onSwitchTheme}>
            Switch to {theme === "dark" ? "light" : "dark"} theme
          </DropdownMenu.Item>
          <DropdownMenu.Item onSelect={onAbout}>About Workouts Explorer</DropdownMenu.Item>
          <DropdownMenu.Separator />
          <DropdownMenu.Item className="danger-item" disabled={signingOut} onSelect={onSignout}>
            {signingOut ? "Signing out..." : "Sign out"}
          </DropdownMenu.Item>
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export function AboutDialog({
  preferences,
  open,
  onOpenChange,
  returnFocus,
}: {
  preferences: Pick<Preferences, "timezone" | "dateFormat">;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  returnFocus: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog-content"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            returnFocus.current?.focus();
          }}
        >
          <div className="dialog-heading">
            <div>
              <Dialog.Title>Workouts Explorer</Dialog.Title>
              <Dialog.Description>A private atlas for a lifetime of movement.</Dialog.Description>
            </div>
            <Dialog.Close className="icon-button" aria-label="Close About Workouts Explorer">
              &times;
            </Dialog.Close>
          </div>
          <div className="about-copy">
            <Mark />
            <p>
              Workouts Explorer turns your personal activity history into routes you can revisit,
              compare, and understand without giving up ownership of the journey.
            </p>
            <p className="version">
              Version {buildInfo.version} |{" "}
              {formatEnglishDate(
                new Date(buildInfo.builtAt),
                { year: "numeric", month: "short", day: "numeric", timeZone: preferences.timezone },
                preferences.dateFormat,
              )}
            </p>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
