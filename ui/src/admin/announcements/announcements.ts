import { formatEnglishDate, validISODate } from "../../common/date";
import { dateTimeFormatter } from "../../common/formatters";
import type { AdminPreferences } from "../../common/api";

export type Announcement = {
  id: string;
  revision: number;
  delivery: "banner" | "email";
  audience: "all" | "specific";
  audienceIds: string[];
  audienceUsernames: string[];
  audienceUsers?: AudienceUser[];
  importance: "informational" | "attention";
  frequency: "every_signin" | "next_signin" | "now_every_signin" | null;
  expiresAt: string | null;
  subject: string;
  message: string;
  status: "draft" | "posted" | "expired" | "rescinded" | "sent";
  createdAt: string;
  storedAt: string;
  mailState: "idle" | "pending" | "failed" | "sent";
  mailError: boolean;
  recipientCount: number;
  sentCount: number;
};
export type AudienceUser = { id: string; username: string; fullName: string };
export function announcementExpiryState(
  value: Pick<Announcement, "delivery" | "expiresAt">,
  now = Date.now(),
): "soon" | "expired" | undefined {
  if (value.delivery !== "banner" || !value.expiresAt) return;
  const remaining = Date.parse(value.expiresAt) - now;
  if (!Number.isFinite(remaining)) return;
  if (remaining <= 0) return "expired";
  if (remaining <= 24 * 60 * 60 * 1000) return "soon";
}
export function announcementCanRescind(
  value: Pick<Announcement, "delivery" | "status" | "expiresAt">,
  now = Date.now(),
) {
  return (
    value.delivery === "banner" &&
    value.status === "posted" &&
    value.expiresAt !== null &&
    Date.parse(value.expiresAt) > now
  );
}
export function announcementEmailFrozen(
  value?: Pick<Announcement, "status" | "mailState" | "sentCount">,
) {
  return Boolean(
    value &&
    (value.status === "sent" ||
      value.sentCount > 0 ||
      value.mailState === "pending" ||
      value.mailState === "sent"),
  );
}
export const FREQUENCIES = [
  { value: "every_signin", label: "Every sign-in" },
  { value: "next_signin", label: "Next sign-in only" },
  { value: "now_every_signin", label: "Now + every sign-in" },
];
export const ANNOUNCEMENT_STATUS = {
  draft: "Draft",
  posted: "Posted",
  expired: "Expired",
  rescinded: "Rescinded",
  sent: "Sent",
};
export function announcementTime(value: string | null, preferences: AdminPreferences) {
  if (!value) return "\u2014";
  const date = new Date(value);
  return `${formatEnglishDate(date, { year: "numeric", month: "short", day: "numeric", timeZone: preferences.timezone }, preferences.dateFormat)}, ${dateTimeFormatter("en-US", { hour: "numeric", minute: "2-digit", hour12: preferences.clockFormat === "12h", timeZone: preferences.timezone }).format(date)}`;
}
export function localDateTime(value: Date, timeZone: string) {
  const parts = dateTimeFormatter("en-US", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    timeZone,
  }).formatToParts(value);
  const get = (name: string) => parts.find((part) => part.type === name)!.value;
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    time: `${get("hour")}:${get("minute")}`,
  };
}
export function expirationInstant(day: string, time: string, timeZone: string): string | undefined {
  if (!validISODate(day) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return;
  const desired = Date.parse(`${day}T${time}:00Z`);
  let guess = desired;
  for (let i = 0; i < 4; i++) {
    const actual = localDateTime(new Date(guess), timeZone);
    const delta = desired - Date.parse(`${actual.date}T${actual.time}:00Z`);
    if (delta === 0) return new Date(guess).toISOString();
    guess += delta;
  }
  return;
}
export function defaultAnnouncementExpiration(timeZone: string, now = Date.now()) {
  return { ...localDateTime(new Date(now + 48 * 3600000), timeZone), time: "00:00" };
}
