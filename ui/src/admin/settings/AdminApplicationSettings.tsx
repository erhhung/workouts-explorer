import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { ApiError, api, type Session } from "../../common/api";
import { useTabActive } from "../../common/components/RetainedTab";
import { Tooltip } from "../../common/components/Tooltip";

type Settings = {
  notifyOnUserRegistration: boolean;
  monitorDatabaseStorage: boolean;
  notifyOnOSMCompletion: boolean;
  storageMetricsConfigured: boolean;
  revision: number;
  osmProcessingRevision: number;
};
type Values = Pick<
  Settings,
  "notifyOnUserRegistration" | "monitorDatabaseStorage" | "notifyOnOSMCompletion"
>;
const key = ["admin-application-settings"] as const;
const help = {
  registration:
    "Notify the administrator by e-mail when an\ninvited user completes account registration",
  storage:
    "Ensure adequate database storage space before starting each\nprocessing batch—disable to skip overhead related to storage\nprobes, waiting for updated metrics, and database vacuuming.\nThis setting will be applied once when a job starts or resumes",
  completion: "Notify the administrator by e-mail when\na region processing job succeeds or fails",
};

export function AdminApplicationSettings({
  session,
  headingId,
}: {
  session: Session;
  headingId: string;
}) {
  const helpID = useId();
  const active = useTabActive(),
    client = useQueryClient(),
    identity = useRef(session);
  identity.current = session;
  const [draft, setDraft] = useState<Partial<Values>>({});
  const query = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => api<Settings>("/api/admin/application-settings", { signal }),
    enabled: active,
  });
  const configured = query.data?.storageMetricsConfigured !== false;
  const values: Values = {
    notifyOnUserRegistration:
      draft.notifyOnUserRegistration ?? query.data?.notifyOnUserRegistration ?? false,
    monitorDatabaseStorage:
      Boolean(query.data) &&
      configured &&
      (draft.monitorDatabaseStorage ?? query.data?.monitorDatabaseStorage ?? true),
    notifyOnOSMCompletion:
      draft.notifyOnOSMCompletion ?? query.data?.notifyOnOSMCompletion ?? false,
  };
  const dirty = Boolean(
    query.data &&
    Object.entries(draft).some(([field, value]) => value !== query.data?.[field as keyof Values]),
  );
  const save = useMutation({
    mutationFn: ({
      values,
      revision,
      osmProcessingRevision,
      csrfToken,
    }: {
      values: Partial<Values>;
      revision: number;
      osmProcessingRevision: number;
      sessionID: string;
      csrfToken: string;
    }) =>
      api<Settings>(
        "/api/admin/application-settings",
        { method: "PATCH", body: JSON.stringify({ ...values, revision, osmProcessingRevision }) },
        csrfToken,
      ),
    onSuccess: (value, request) => {
      const current = client.getQueryData<Session>(["admin-session"]);
      if (
        current?.id !== request.sessionID ||
        current.csrfToken !== request.csrfToken ||
        identity.current.id !== request.sessionID
      )
        return;
      client.setQueryData(key, value);
      client.invalidateQueries({ queryKey: ["admin-osm-processing-settings"] });
      setDraft({});
    },
    onError: (error, request) => {
      const current = client.getQueryData<Session>(["admin-session"]);
      if (current?.id !== request.sessionID || current.csrfToken !== request.csrfToken) return;
      if (error instanceof ApiError && error.status === 409) void query.refetch();
    },
  });
  const control = (field: keyof Values, label: string, content: string, disabled = false) => (
    <Tooltip
      className="application-setting-container"
      id={`${helpID}-${field}`}
      asChild
      content={content}
      multiline
      keyboardFocusOnly
      bubbleClassName="application-setting-tooltip"
      focusable={disabled}
    >
      <label className="field application-setting">
        <span className="checkbox-option">
          <input
            aria-describedby={`${helpID}-${field}`}
            type="checkbox"
            checked={values[field]}
            disabled={!query.data || save.isPending || disabled}
            onChange={(event) => {
              setDraft((old) => ({ ...old, [field]: event.target.checked }));
              save.reset();
            }}
          />
          <span>{label}</span>
        </span>
      </label>
    </Tooltip>
  );
  return (
    <section
      className="workouts-section application-settings-page page-centered"
      aria-labelledby={headingId}
    >
      <div className="section-line">
        <h2 id={headingId} tabIndex={-1}>
          Settings
        </h2>
      </div>
      <form
        className="application-settings-form"
        aria-busy={query.isPending}
        onSubmit={(event) => {
          event.preventDefault();
          if (!query.data || !dirty || save.isPending) return;
          const payload: Partial<Values> = {
            notifyOnUserRegistration: values.notifyOnUserRegistration,
            notifyOnOSMCompletion: values.notifyOnOSMCompletion,
          };
          if (configured) payload.monitorDatabaseStorage = values.monitorDatabaseStorage;
          save.mutate({
            values: payload,
            revision: query.data.revision,
            osmProcessingRevision: query.data.osmProcessingRevision,
            sessionID: session.id,
            csrfToken: session.csrfToken,
          });
        }}
      >
        <div className="preferences-body application-settings-body">
          <section
            className="application-settings-category"
            aria-labelledby="application-settings-accounts"
          >
            <h3 className="application-settings-section-heading" id="application-settings-accounts">
              Accounts
            </h3>
            {control(
              "notifyOnUserRegistration",
              "Notify on new account registration",
              help.registration,
            )}
          </section>
          <section
            className="application-settings-category"
            aria-labelledby="application-settings-osm"
          >
            <h3 className="application-settings-section-heading" id="application-settings-osm">
              OSM processing
            </h3>
            {control(
              "monitorDatabaseStorage",
              "Monitor available database storage",
              help.storage,
              !configured,
            )}
            {control(
              "notifyOnOSMCompletion",
              "Notify on job completion or failure",
              help.completion,
            )}
          </section>
          {query.isPending && (
            <p className="visually-hidden" role="status">
              Loading application settings...
            </p>
          )}
          {query.isError && (
            <div role="alert">
              <p className="content-state-message">Application settings are unavailable.</p>
              <button type="button" className="secondary" onClick={() => void query.refetch()}>
                Retry
              </button>
            </div>
          )}
          {save.isError && (
            <p className="error-summary" role="alert">
              {save.error instanceof ApiError && save.error.status === 409
                ? "Settings changed elsewhere. Review the latest values and save again."
                : "Could not save application settings. Try again."}
            </p>
          )}
        </div>
        <div className="dialog-actions">
          <button
            type="submit"
            className="primary preferences-action"
            disabled={!dirty || save.isPending || !query.data}
            aria-busy={save.isPending}
          >
            {save.isPending ? "Saving..." : "Save"}
          </button>
        </div>
      </form>
    </section>
  );
}
