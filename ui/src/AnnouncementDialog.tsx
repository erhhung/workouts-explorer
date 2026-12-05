import * as Dialog from "./Dialog";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { api, ApiError } from "./api";
import { useAdminPreferences } from "./AdminPreferences";
import { PreferenceSelect } from "./PreferenceSelect";
import { DateInput } from "./DateInput";
import { TimeOfDayField } from "./TimeOfDayField";
import { InfoTip } from "./Tooltip";
import { AnnouncementAudiencePicker } from "./AnnouncementAudiencePicker";
import {
  announcementEmailFrozen,
  defaultAnnouncementExpiration,
  expirationInstant,
  FREQUENCIES,
  localDateTime,
  type Announcement,
  type AudienceUser,
} from "./announcements";

export function AnnouncementDialog({
  id,
  initial,
  editing,
  csrfToken,
  onSaved,
  onClose,
  onReturnFocus,
}: {
  id: string;
  initial?: Announcement;
  editing: boolean;
  csrfToken: string;
  onSaved: (value: Announcement) => void;
  onClose: () => void;
  onReturnFocus: () => void;
}) {
  const client = useQueryClient();
  const prefs = useAdminPreferences(),
    prefix = useId(),
    form = useRef<HTMLFormElement>(null),
    messageRef = useRef<HTMLTextAreaElement>(null),
    actions = useRef<HTMLDivElement>(null),
    pointerFocus = useRef(false);
  const expiration = initial
    ? initial.expiresAt
      ? localDateTime(new Date(initial.expiresAt), prefs.timezone)
      : { date: "", time: "00:00" }
    : defaultAnnouncementExpiration(prefs.timezone);
  const [delivery, setDelivery] = useState(initial?.delivery ?? "banner"),
    [audience, setAudience] = useState(initial?.audience ?? "all");
  const [importance, setImportance] = useState(initial?.importance ?? "informational"),
    [frequency, setFrequency] = useState(initial?.frequency ?? "every_signin");
  const [selected, setSelected] = useState(initial?.audienceIds ?? []),
    [day, setDay] = useState(expiration.date),
    [time, setTime] = useState(expiration.time);
  const [subject, setSubject] = useState(initial?.subject || "Workouts Explorer announcement"),
    [message, setMessage] = useState(initial?.message ?? "");
  const [revision, setRevision] = useState(editing ? initial!.revision : 0),
    [pending, setPending] = useState(false),
    [error, setError] = useState("");
  const [messageInvalid, setMessageInvalid] = useState(false),
    [subjectInvalid, setSubjectInvalid] = useState(false),
    [audienceValidation, setAudienceValidation] = useState(false),
    [audienceInvalid, setAudienceInvalid] = useState(false),
    [actionMenuWidth, setActionMenuWidth] = useState(0);
  const initialInstant = expirationInstant(expiration.date, expiration.time, prefs.timezone);
  const [expiresInvalid, setExpiresInvalid] = useState(
    delivery === "banner" && (!initialInstant || Date.parse(initialInstant) < Date.now() + 600000),
  );
  const users = useQuery({
    queryKey: ["admin-announcement-audience"],
    queryFn: ({ signal }) =>
      api<{ items: AudienceUser[] }>("/api/admin/announcements/audience", { signal }),
    staleTime: 15000,
  });
  const options = users.data?.items ?? [];
  const fallback = new Map(
    (initial?.audienceIds ?? []).map((id, index) => [
      id,
      initial!.audienceUsernames[index] ?? "unavailable",
    ]),
  );
  const validateExpiration = useCallback(() => {
    const input = form.current?.elements.namedItem("expiresDate");
    if (!(input instanceof HTMLInputElement)) return;
    setDay(input.value);
    const instant = expirationInstant(input.value, time, prefs.timezone);
    setExpiresInvalid(
      !input.validity.valid || !instant || Date.parse(instant) < Date.now() + 600000,
    );
  }, [time, prefs.timezone]);
  const saved = useQuery({
    queryKey: ["admin-announcement-delivery", id],
    queryFn: ({ signal }) => api<Announcement>(`/api/admin/announcements/${id}`, { signal }),
    enabled: pending,
    refetchInterval: pending ? 1000 : false,
    retry: false,
  });
  useEffect(() => {
    const value = saved.data;
    if (!pending || !value) return;
    setRevision(value.revision);
    if (value.status === "sent") {
      onSaved(value);
      onClose();
    } else if (value.mailState === "failed") {
      setPending(false);
      setError("No e-mails could be sent. Correct the announcement or try again.");
    }
  }, [saved.data, pending]);
  useEffect(() => {
    if (pending && saved.isError)
      setError("Delivery status could not be loaded. Your send is retained; please try again.");
  }, [saved.isError, pending]);
  const currentDelivery = saved.data ?? (editing ? initial : undefined);
  const frozen = announcementEmailFrozen(currentDelivery);
  const mutation = useMutation({
    mutationFn: ({
      action,
      expiresAt,
    }: {
      action: "draft" | "publish";
      expiresAt: string | null;
    }) =>
      api<Announcement>(
        `/api/admin/announcements/${id}`,
        {
          method: "PUT",
          body: JSON.stringify({
            revision,
            action,
            delivery,
            audience,
            audienceIds: audience === "specific" ? selected : [],
            importance,
            frequency: delivery === "banner" ? frequency : null,
            expiresAt,
            subject: delivery === "email" ? subject : "",
            message,
          }),
        },
        csrfToken,
      ),
    onSuccess: (value, variables) => {
      setRevision(value.revision);
      if (variables.action === "publish" && value.delivery === "email" && value.status !== "sent") {
        client.setQueryData(["admin-announcement-delivery", id], value);
        onSaved(value);
        setPending(true);
        return;
      }
      onSaved(value);
      onClose();
    },
    onError: (failure) =>
      setError(
        failure instanceof ApiError
          ? (failure.problem.detail ?? "The announcement could not be saved. Please try again.")
          : "The announcement could not be saved. Please try again.",
      ),
  });
  const busy = mutation.isPending || pending;
  const invalid =
    messageInvalid ||
    (delivery === "email" && subjectInvalid) ||
    (delivery === "banner" && expiresInvalid) ||
    (audience === "specific" && audienceInvalid);
  function submit(action: "draft" | "publish") {
    if (busy || invalid) return;
    setError("");
    const field = form.current?.elements.namedItem("expiresDate");
    const dateValue = field instanceof HTMLInputElement ? field.value : day;
    const expiresAt =
      delivery === "banner" ? expirationInstant(dateValue, time, prefs.timezone) : undefined;
    if (action === "publish") {
      const invalidAudience =
        audience === "specific" &&
        (!selected.length || selected.some((id) => !options.some((user) => user.id === id)));
      const invalidExpiry =
        delivery === "banner" && (!expiresAt || Date.parse(expiresAt) < Date.now() + 600000);
      setMessageInvalid(!message.trim());
      setAudienceValidation(true);
      setSubjectInvalid(delivery === "email" && !subject.trim());
      setExpiresInvalid(Boolean(invalidExpiry));
      if (
        invalidAudience ||
        !message.trim() ||
        (delivery === "email" && !subject.trim()) ||
        invalidExpiry
      ) {
        setError(
          invalidAudience
            ? "Select at least one active user."
            : invalidExpiry
              ? "Expiration must be at least 10 minutes from now."
              : !message.trim()
                ? "Enter an announcement message."
                : "Enter an e-mail subject.",
        );
        return;
      }
    }
    mutation.mutate({ action, expiresAt: expiresAt ?? null });
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog-content compact-dialog announcement-dialog"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            document.getElementById(`${prefix}-delivery`)?.focus();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            onReturnFocus();
          }}
        >
          <div className="dialog-heading">
            <div>
              <Dialog.Title>{editing ? "Edit announcement" : "Create announcement"}</Dialog.Title>
              <Dialog.Description className="visually-hidden">
                Publish a banner or send an e-mail to ordinary users.
              </Dialog.Description>
            </div>
            <Dialog.Close
              className="icon-button"
              aria-label="Close announcement"
              disabled={busy}
            >
              &times;
            </Dialog.Close>
          </div>
          <form
            ref={form}
            className="announcement-form"
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              submit("publish");
            }}
          >
            <div className="settings-grid">
              <PreferenceSelect
                id={`${prefix}-delivery`}
                label="Delivery"
                name="delivery"
                defaultValue="banner"
                value={delivery}
                options={[
                  { value: "banner", label: "Banner" },
                  { value: "email", label: "E-mail" },
                ]}
                disabled={editing || revision > 0 || busy || frozen}
                onValueChange={(value) => {
                  setDelivery(value as typeof delivery);
                  if (value === "banner" && !day) {
                    const next = defaultAnnouncementExpiration(prefs.timezone);
                    setDay(next.date);
                    setTime(next.time);
                  }
                }}
              />
              <PreferenceSelect
                id={`${prefix}-audience`}
                label="Audience"
                name="audience"
                defaultValue="all"
                value={audience}
                options={[
                  { value: "all", label: "All users" },
                  { value: "specific", label: "Specific users" },
                ]}
                disabled={busy || frozen}
                onValueChange={(value) => {
                  setAudience(value as typeof audience);
                  setAudienceValidation(false);
                  setAudienceInvalid(false);
                }}
              />
              {audience === "specific" && (
                <AnnouncementAudiencePicker
                  users={options}
                  value={selected}
                  onChange={setSelected}
                  fallback={fallback}
                  disabled={busy || frozen || users.isPending}
                  validate={audienceValidation}
                  onInvalidChange={setAudienceInvalid}
                />
              )}
              <PreferenceSelect
                id={`${prefix}-importance`}
                label="Importance"
                name="importance"
                defaultValue="informational"
                value={importance}
                options={[
                  { value: "informational", label: "Informational" },
                  { value: "attention", label: "Attention!" },
                ]}
                disabled={busy || frozen}
                onValueChange={(value) => setImportance(value as typeof importance)}
              />
              {delivery === "banner" ? (
                <PreferenceSelect
                  id={`${prefix}-frequency`}
                  label="Frequency"
                  name="frequency"
                  defaultValue="every_signin"
                  value={frequency}
                  options={FREQUENCIES}
                  disabled={busy || frozen}
                  onValueChange={(value) => setFrequency(value as typeof frequency)}
                />
              ) : null}
              {delivery === "banner" && (
                <div className="field field--wide">
                  <div className="source-field-label">
                    <label htmlFor={`${prefix}-expires`}>Expires</label>
                    <InfoTip label="About Expires" content="Minimum of 10 minutes from now" />
                  </div>
                  <div className="announcement-expiration">
                    <DateInput
                      id={`${prefix}-expires`}
                      name="expiresDate"
                      defaultValue={day}
                      required
                      aria-invalid={expiresInvalid || undefined}
                      onValidityChange={validateExpiration}
                      disabled={busy}
                    />
                    <TimeOfDayField
                      id={`${prefix}-time`}
                      value={time}
                      onChange={setTime}
                      disabled={busy}
                      preferences={{ clockFormat: "12h", timezone: prefs.timezone }}
                      label="Expiration time"
                      hideLabel
                      description={`In ${prefs.timezone}`}
                    />
                  </div>
                </div>
              )}
              {delivery === "email" && (
                <div className="field field--wide">
                  <label htmlFor={`${prefix}-subject`}>Subject</label>
                  <input
                    id={`${prefix}-subject`}
                    value={subject}
                    maxLength={200}
                    aria-invalid={subjectInvalid || undefined}
                    disabled={busy || frozen}
                    onBlur={() => setSubjectInvalid(!subject.trim())}
                    onChange={(event) => {
                      setSubject(event.target.value);
                      if (event.target.value.trim()) setSubjectInvalid(false);
                    }}
                  />
                </div>
              )}
              <div className="field field--wide">
                <label htmlFor={`${prefix}-message`}>Message</label>
                <textarea
                  id={`${prefix}-message`}
                  ref={messageRef}
                  rows={3}
                  maxLength={8000}
                  value={message}
                  disabled={busy || frozen}
                  aria-invalid={messageInvalid || undefined}
                  onPointerDown={() => {
                    pointerFocus.current = true;
                  }}
                  onPointerUp={() => {
                    pointerFocus.current = false;
                  }}
                  onFocus={(event) => {
                    if (!pointerFocus.current)
                      event.currentTarget.setSelectionRange(message.length, message.length);
                  }}
                  onBlur={() => {
                    pointerFocus.current = false;
                    setMessageInvalid(!message.trim());
                  }}
                  onChange={(event) => {
                    setMessage(event.target.value);
                    if (event.target.value.trim()) setMessageInvalid(false);
                  }}
                />
              </div>
            </div>
            {(error || users.isError) && (
              <div className="announcement-error">
                <p className="error-summary" role="alert">
                  {error || "The active audience could not be loaded. Please try again."}
                </p>
              </div>
            )}
            <div className="dialog-actions">
              <div className="announcement-actions" ref={actions}>
                <button
                  type="button"
                  className="secondary"
                  disabled={busy}
                  onClick={onClose}
                >
                  Discard
                </button>
                <div className="announcement-submit" aria-busy={busy || undefined}>
                  <button className="primary" type="submit" disabled={busy || invalid}>
                    {delivery === "email" ? "Send" : "Post"}
                  </button>
                  <DropdownMenu.Root
                    onOpenChange={(open) => {
                      if (open)
                        setActionMenuWidth(actions.current?.getBoundingClientRect().width ?? 0);
                    }}
                  >
                    <DropdownMenu.Trigger
                      className="primary announcement-submit-caret"
                      aria-label="Announcement save options"
                      disabled={busy || frozen || invalid}
                    >
                      <span aria-hidden="true">v</span>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content
                        className="menu-content dialog-menu-content announcement-save-menu"
                        style={{ width: actionMenuWidth || undefined }}
                        align="end"
                        sideOffset={8}
                      >
                        <DropdownMenu.Item onSelect={() => submit("draft")}>
                          Save as draft
                        </DropdownMenu.Item>
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
                </div>
              </div>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
