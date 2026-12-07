package testsupport

import (
	"context"
	"os"
	"testing"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

func DiagnosticReaderDatabases(t *testing.T) (*pgxpool.Pool, *pgxpool.Pool) {
	t.Helper()
	apiURL, adminURL := os.Getenv("API_DATABASE_URL"), os.Getenv("MIGRATION_DATABASE_URL")
	if apiURL == "" || adminURL == "" {
		t.Skip("API_DATABASE_URL and MIGRATION_DATABASE_URL are required")
	}
	apiDB, err := pgxpool.New(context.Background(), apiURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(apiDB.Close)
	adminDB, err := pgxpool.New(context.Background(), adminURL)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(adminDB.Close)
	return apiDB, adminDB
}

func DiagnosticReaderAccount(t *testing.T, adminDB *pgxpool.Pool) (uuid.UUID, uuid.UUID) {
	t.Helper()
	principalID, accountID := InsertSourceTestUser(t, adminDB)
	t.Cleanup(func() {
		ctx := context.Background()
		tx := IntegrationAccountTransaction(t, adminDB, accountID)
		defer tx.Rollback(ctx)
		// Delete only this fixture's reservations, including deliberately retained ones.
		if _, err := tx.Exec(ctx, `DELETE FROM app.matcher_slots WHERE account_id=$1`, accountID); err != nil {
			t.Error(err)
			return
		}
		if err := tx.Commit(ctx); err != nil {
			t.Error(err)
		}
	})
	return principalID, accountID
}
