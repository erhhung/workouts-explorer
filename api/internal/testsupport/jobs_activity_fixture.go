package testsupport

import (
	"context"

	"github.com/jackc/pgx/v5"
)

type IngestActivityTx struct {
	pgx.Tx
	QueryFunc func(string, ...any) (pgx.Rows, error) `json:"-"`
}

func (tx IngestActivityTx) Query(_ context.Context, query string, args ...any) (pgx.Rows, error) {
	return tx.QueryFunc(query, args...)
}
