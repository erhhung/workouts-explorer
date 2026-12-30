import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useRef, useState } from "react";
import { api, ApiError, type Pagination, type Session } from "../../common/api";
import { DataTable, TableCaption, TableFooter } from "../../common/components/DataTable";
import * as Dialog from "../../common/components/Dialog";
import { PageNavigation } from "../../common/components/PageNavigation";
import { useTabActive } from "../../common/components/RetainedTab";
import { SearchField } from "../../common/components/SearchField";
import { SortIndicator } from "../../common/components/SortIndicator";
import {
  TableActionMenuContent,
  TableActionMenuRoot,
  TableActionMenuTrigger,
} from "../../common/components/TableActionMenuContent";
import { TableViewport } from "../../common/components/TableViewport";
import { TableRetryAction } from "../../common/components/TableRetryAction";
import { TextAction } from "../../common/components/TextAction";
import { Tooltip } from "../../common/components/Tooltip";
import { tableEmptyMessage } from "../../common/tableMessages";
import { tableVisibleRowLimit } from "../../common/tableLayout";
import { useAdminPreferences } from "../AdminPreferences";
import { AnnouncementDialog } from "./AnnouncementDialog";
import {
  ANNOUNCEMENT_STATUS,
  announcementCanRescind,
  announcementEmailFrozen,
  announcementExpiryState,
  announcementTime,
  FREQUENCIES,
  type Announcement,
} from "./announcements";

const columns = [
  { field: "created-at", label: "Created", direction: "desc" },
  { field: "audience", label: "Audience", direction: "asc" },
  { field: "delivery", label: "Delivery", direction: "asc" },
  { field: "frequency", label: "Frequency", direction: "asc" },
  { field: "expires-at", label: "Expires", direction: "desc" },
  { field: "status", label: "Status", direction: "asc" },
] as const;
const freshId = () => crypto.randomUUID().replaceAll("-", "").toUpperCase();
export function AdminAnnouncements({
  session,
  polling,
  headingId,
}: {
  session: Session;
  polling: number;
  headingId: string;
}) {
  const prefs = useAdminPreferences(),
    active = useTabActive(),
    client = useQueryClient();
  const [search, setSearch] = useState(""),
    [page, setPage] = useState(1),
    [sort, setSort] = useState<{ field: string; direction: "asc" | "desc" }>({
      field: "created-at",
      direction: "desc",
    });
  const [editor, setEditor] = useState<{ id: string; initial?: Announcement; editing: boolean }>(),
    [deleting, setDeleting] = useState<Announcement>(),
    [deleteError, setDeleteError] = useState(""),
    [openMenu, setOpenMenu] = useState<string | null>(null),
    [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const create = useRef<HTMLButtonElement>(null),
    scroll = useRef<HTMLDivElement>(null),
    focus = useRef<HTMLElement | null>(null),
    table = useRef<HTMLTableElement>(null),
    cancelDelete = useRef<HTMLButtonElement>(null);
  const query = useQuery({
    queryKey: ["admin-announcements", session.id, search, page, prefs.pageSize, sort],
    queryFn: ({ signal }) =>
      api<{ items: Announcement[]; pagination: Pagination }>(
        `/api/admin/announcements?${new URLSearchParams({ search, page: String(page), pageSize: String(prefs.pageSize), sort: sort.field, direction: sort.direction })}`,
        { signal },
      ),
    enabled: active,
    refetchInterval: active ? Math.max(5, polling) * 1000 : false,
    refetchIntervalInBackground: false,
    placeholderData: keepPreviousData,
  });
  const items = query.data?.items ?? [];
  useEffect(() => setPage(1), [prefs.pageSize]);
  useEffect(() => {
    if (query.data && page > Math.max(1, query.data.pagination.totalPages))
      setPage(Math.max(1, query.data.pagination.totalPages));
  }, [query.data, page]);
  useEffect(() => {
    if (!active) {
      setEditor(undefined);
      setDeleting(undefined);
    }
  }, [active]);
  const command = useMutation({
    mutationFn: async ({
      value,
      action,
    }: {
      value: Announcement;
      action: "rescind" | "delete";
    }): Promise<Announcement | void> =>
      action === "delete"
        ? api<void>(
            `/api/admin/announcements/${value.id}?revision=${value.revision}`,
            { method: "DELETE" },
            session.csrfToken,
          )
        : api<Announcement>(
            `/api/admin/announcements/${value.id}/commands`,
            { method: "POST", body: JSON.stringify({ action, revision: value.revision }) },
            session.csrfToken,
          ),
    onSuccess: () => {
      setDeleting(undefined);
      setDeleteError("");
      void client.invalidateQueries({ queryKey: ["admin-announcements"] });
    },
    onError: (failure, variables) => {
      const message =
        failure instanceof ApiError
          ? (failure.problem.detail ?? "The announcement could not be updated.")
          : "The announcement could not be updated.";
      if (variables.action === "delete") setDeleteError(message);
      else setError(message);
    },
  });
  const remember = (value: Announcement) => {
    focus.current =
      table.current?.querySelector<HTMLElement>(
        `tr[data-announcement-id="${value.id}"] .data-table-action-trigger`,
      ) ?? null;
  };
  const restore = () => {
    (focus.current?.isConnected ? focus.current : create.current)?.focus({ preventScroll: true });
  };
  const disabled = command.isPending || query.isPending || query.isPlaceholderData;
  useEffect(() => {
    setOpenMenu(null);
  }, [active, disabled, session.id, search, page, prefs.pageSize, sort]);
  return (
    <section
      className="data-table-section data-table-section--narrow announcements-section page-centered"
      data-paging-region
    >
      <TableCaption title="Announcements" id={headingId} headingRef={heading}>
        <TextAction
          ref={create}
          onClick={() => {
            focus.current = create.current;
            setEditor({ id: freshId(), editing: false });
          }}
        >
          Create an announcement
        </TextAction>
      </TableCaption>
      <SearchField
        label="Search announcements"
        id="announcement-search"
        value={search}
        data-unfocused-shortcuts
        placeholder="Search announcements"
        onChange={(event) => {
          setSearch(event.target.value);
          setPage(1);
        }}
      />
      {error && (
        <p className="error-summary" role="alert">
          {error}
        </p>
      )}
      {query.isError && items.length > 0 && (
        <div className="stats-report-feedback" role="alert">
          Announcements could not be refreshed.
          <button className="secondary" onClick={() => void query.refetch()}>
            Retry
          </button>
        </div>
      )}
      <TableViewport
        fitPageRows
        scrollLabel="Announcement rows"
        flush
        scrollRef={scroll}
        stickyHeader
        className="data-table-scroll"
        rowSlots={tableVisibleRowLimit(prefs.pageSize)}
        rowClassName="data-table-row-measure"
        rowSample={<span className="data-table-row-sample">Sample announcement</span>}
        busy={query.isFetching}
        message={
          query.isPending
            ? "Loading announcements..."
            : !items.length && query.isError
              ? "Announcements are unavailable."
              : !items.length
                ? tableEmptyMessage("announcements", { search })
                : undefined
        }
        messageAction={
          query.isError && !items.length && !query.isFetching ? (
            <TableRetryAction
              onRetry={() => query.refetch()}
              retryKey={query.error}
              focusRef={heading}
            />
          ) : undefined
        }
      >
        <DataTable
          className="announcements-table"
          ref={table}
          pinnedColumns={{ left: [0], right: [5, 6] }}
          fitContentColumns={[0, 2, 3, 4, 5, 6]}
        >
          <colgroup>
            <col style={{ width: "13rem" }} />
            <col />
            <col style={{ width: "var(--announcement-delivery-width, 8.5rem)" }} />
            <col style={{ width: "var(--announcement-frequency-width, 11rem)" }} />
            <col style={{ width: "13rem" }} />
            <col style={{ width: "var(--announcement-status-width, 8rem)" }} />
            <col className="data-table-actions-col" />
          </colgroup>
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.field}
                  scope="col"
                  aria-sort={
                    sort.field === column.field
                      ? sort.direction === "asc"
                        ? "ascending"
                        : "descending"
                      : "none"
                  }
                >
                  <button
                    type="button"
                    onClick={() => {
                      setSort({
                        field: column.field,
                        direction:
                          sort.field === column.field
                            ? sort.direction === "asc"
                              ? "desc"
                              : "asc"
                            : column.direction,
                      });
                      setPage(1);
                    }}
                  >
                    <span className="column-label">{column.label}</span>
                    <SortIndicator
                      direction={sort.field === column.field ? sort.direction : undefined}
                    />
                  </button>
                </th>
              ))}
              <th scope="col">
                <span className="visually-hidden">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {items.map((item) => {
              const users = new Map(item.audienceUsers?.map((user) => [user.id, user]));
              const editBlocked = item.delivery === "email" && announcementEmailFrozen(item);
              const expiryState = announcementExpiryState(item);
              return (
                <tr key={item.id} data-announcement-id={item.id}>
                  <td>{announcementTime(item.createdAt, prefs)}</td>
                  <td>
                    {item.audience === "all" ? (
                      "All users"
                    ) : (
                      <span className="announcement-audience-cell">
                        {item.audienceUsernames.length ? (
                          item.audienceUsernames.map((username, index) => {
                            const user = users.get(item.audienceIds[index]);
                            return (
                              <Fragment key={item.audienceIds[index] ?? username}>
                                {index > 0 ? ", " : ""}
                                {user?.fullName ? (
                                  <Tooltip
                                    content={user.fullName}
                                    portal
                                    className="announcement-audience-user"
                                  >
                                    <span>@{username}</span>
                                  </Tooltip>
                                ) : (
                                  <span>@{username}</span>
                                )}
                              </Fragment>
                            );
                          })
                        ) : (
                          <span className="data-table-na">n/a</span>
                        )}
                      </span>
                    )}
                  </td>
                  <td>{item.delivery === "banner" ? "Banner" : "E-mail"}</td>
                  <td>
                    {item.delivery === "banner" && item.frequency ? (
                      FREQUENCIES.find((value) => value.value === item.frequency)?.label
                    ) : (
                      <span className="data-table-na">n/a</span>
                    )}
                  </td>
                  <td className={expiryState ? `announcement-expires--${expiryState}` : undefined}>
                    {item.delivery === "banner" && item.expiresAt ? (
                      announcementTime(item.expiresAt, prefs)
                    ) : (
                      <span className="data-table-na">n/a</span>
                    )}
                  </td>
                  <td>
                    <span className={`table-status announcement-status--${item.status}`}>
                      {ANNOUNCEMENT_STATUS[item.status]}
                    </span>
                  </td>
                  <td className="data-table-actions-cell">
                    <TableActionMenuRoot
                      open={active && !disabled && openMenu === item.id}
                      onOpenChange={(open) => setOpenMenu(open ? item.id : null)}
                    >
                      <TableActionMenuTrigger
                        className="data-table-action-trigger"
                        aria-label={`Actions for announcement ${announcementTime(item.createdAt, prefs)}`}
                        disabled={disabled}
                      >
                        <span aria-hidden="true">...</span>
                      </TableActionMenuTrigger>
                      <DropdownMenu.Portal>
                        <TableActionMenuContent>
                          <DropdownMenu.Item
                            disabled={editBlocked}
                            onSelect={() => {
                              remember(item);
                              setEditor({ id: item.id, initial: item, editing: true });
                            }}
                          >
                            Edit announcement
                          </DropdownMenu.Item>
                          <DropdownMenu.Item
                            onSelect={() => {
                              remember(item);
                              setEditor({ id: freshId(), initial: item, editing: false });
                            }}
                          >
                            Copy announcement
                          </DropdownMenu.Item>
                          {item.delivery === "banner" && (
                            <DropdownMenu.Item
                              disabled={!announcementCanRescind(item)}
                              onSelect={() => {
                                if (!announcementCanRescind(item)) {
                                  setError("Only a posted, unexpired banner can be rescinded.");
                                  void query.refetch();
                                  return;
                                }
                                setError("");
                                command.mutate({ value: item, action: "rescind" });
                              }}
                            >
                              Rescind announcement
                            </DropdownMenu.Item>
                          )}
                          <DropdownMenu.Separator />
                          <DropdownMenu.Item
                            className="danger-item"
                            onSelect={() => {
                              remember(item);
                              setError("");
                              setDeleteError("");
                              setDeleting(item);
                            }}
                          >
                            Delete announcement
                          </DropdownMenu.Item>
                        </TableActionMenuContent>
                      </DropdownMenu.Portal>
                    </TableActionMenuRoot>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </DataTable>
      </TableViewport>
      <TableFooter flush>
        <PageNavigation
          label="Announcement pages"
          value={query.data?.pagination ?? { page, totalPages: 0 }}
          busy={query.isFetching}
          unavailable={!query.data}
          keyboardDefault
          onPage={setPage}
        />
      </TableFooter>
      {editor && (
        <AnnouncementDialog
          key={editor.id}
          {...editor}
          csrfToken={session.csrfToken}
          onClose={() => setEditor(undefined)}
          onReturnFocus={restore}
          onSaved={() => void client.invalidateQueries({ queryKey: ["admin-announcements"] })}
        />
      )}
      <Dialog.Root
        open={Boolean(deleting)}
        onOpenChange={(open) => {
          if (!open && !command.isPending) setDeleting(undefined);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="dialog-content compact-dialog single-deletion-dialog title-only-confirmation"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              cancelDelete.current?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              restore();
            }}
          >
            <div className="dialog-heading">
              <Dialog.Title>Delete announcement?</Dialog.Title>
            </div>
            {deleteError && (
              <p className="error-summary" role="alert">
                {deleteError}
              </p>
            )}
            <div className="dialog-actions">
              <Dialog.Close className="secondary" ref={cancelDelete} disabled={command.isPending}>
                Cancel
              </Dialog.Close>
              <button
                className="danger-action"
                disabled={command.isPending}
                aria-busy={command.isPending || undefined}
                onClick={() => {
                  if (deleting) {
                    setDeleteError("");
                    command.mutate({ value: deleting, action: "delete" });
                  }
                }}
              >
                Yes
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}
