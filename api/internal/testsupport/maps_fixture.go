package testsupport

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type BulkCoverageTx struct {
	pgx.Tx
	Rows      pgx.Rows `json:"-"`
	Queries   []string `json:"-"`
	Arguments []any    `json:"-"`
}

func (tx *BulkCoverageTx) Query(_ context.Context, query string, arguments ...any) (pgx.Rows, error) {
	tx.Queries = append(tx.Queries, query)
	tx.Arguments = arguments
	return tx.Rows, nil
}

type CoverageStatsTx struct {
	pgx.Tx
	Row        pgx.Row `json:"-"`
	Reads      int     `json:"-"`
	QueryValue string  `json:"-"`
	Arguments  []any   `json:"-"`
}

func (tx *CoverageStatsTx) QueryRow(_ context.Context, query string, arguments ...any) pgx.Row {
	tx.Reads++
	tx.QueryValue, tx.Arguments = query, arguments
	return tx.Row
}

type CoverageStatsScanError struct {
	Err error `json:"-"`
}

func (row CoverageStatsScanError) Scan(...any) error { return row.Err }

type CoverageDetailTx struct {
	CoverageStatsTx

	Settings []string `json:"-"`
	SetError error    `json:"-"`
}

func (tx *CoverageDetailTx) Exec(_ context.Context, query string, _ ...any) (pgconn.CommandTag, error) {
	tx.Settings = append(tx.Settings, query)
	return pgconn.CommandTag{}, tx.SetError
}
