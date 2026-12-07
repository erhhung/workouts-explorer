package testsupport

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type AllTimeSelectionTx struct {
	pgx.Tx
	QueryValue string `json:"-"`
	Args       []any  `json:"-"`
}

func (tx *AllTimeSelectionTx) Exec(_ context.Context, query string, args ...any) (pgconn.CommandTag, error) {
	tx.QueryValue, tx.Args = query, args
	return pgconn.NewCommandTag("INSERT 0 5003"), nil
}
