import { queryOptions, useQuery } from "@tanstack/react-query";
import {
  api,
  type AccountPreferences,
  type AccountPreferencesPatch,
  type AdminPreferences,
  type Profile,
  type Session,
} from "../api";
import { browserTimeZone } from "../browserTimeZone";
import { accountPreferencesOnly } from "../browserTablePreferences";
import { DEFAULT_DATE_FORMAT } from "../date";

export function useOwnerInitialization(session: Session | undefined) {
  return useQuery({
    queryKey: ["owner-initialization", session?.id, session?.identity.id],
    enabled: Boolean(session),
    staleTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    queryFn: async ({ signal }) => {
      const [profile, stored] = await Promise.all([
        api<Profile>("/api/me", { signal }),
        api<AccountPreferences>("/api/me/preferences", { signal }).then(accountPreferencesOnly),
      ]);
      const preferences = stored.initialized
        ? stored
        : await api<AccountPreferences>(
            "/api/me/preferences?initializeOnly=true",
            {
              method: "PATCH",
              signal,
              body: JSON.stringify({
                theme: stored.theme,
                units: stored.units,
                timezone: browserTimeZone(),
                firstWeekday: stored.firstWeekday,
                clockFormat: stored.clockFormat,
                dateFormat: stored.dateFormat ?? DEFAULT_DATE_FORMAT,
                workoutColumns: stored.workoutColumns ?? [],
                coverageDiagnosticsEnabled: false,
              } satisfies AccountPreferencesPatch),
            },
            session!.csrfToken,
          ).then(accountPreferencesOnly);
      return { profile, preferences };
    },
  });
}

export type OwnerInitialization = ReturnType<typeof useOwnerInitialization>;

export function adminProfileQuery() {
  return queryOptions({
    queryKey: ["admin-profile"],
    staleTime: Infinity,
    queryFn: ({ signal }) => api<Profile>("/api/admin/me", { signal }),
  });
}

export function adminPreferencesQuery(session: Session) {
  return queryOptions({
    queryKey: ["admin-preferences"],
    staleTime: Infinity,
    queryFn: async ({ signal }) => {
      const stored = await api<AdminPreferences>("/api/admin/me/preferences", { signal }).then(
        accountPreferencesOnly,
      );
      return stored.initialized
        ? stored
        : api<AdminPreferences>(
            "/api/admin/me/preferences?initializeOnly=true",
            { method: "PATCH", body: JSON.stringify({ timezone: browserTimeZone() }), signal },
            session.csrfToken,
          ).then(accountPreferencesOnly);
    },
  });
}
