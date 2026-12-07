package testsupport

import (
	"context"
	"reflect"

	"github.com/jackc/pgx/v5"
)

type ActivityDisplayRow []any

func (row ActivityDisplayRow) Scan(destinations ...any) error {
	for index, value := range row {
		if value != nil {
			reflect.ValueOf(destinations[index]).Elem().Set(reflect.ValueOf(value))
		}
	}
	return nil
}

type ActivityDisplayRows struct {
	pgx.Rows
	RowData   []ActivityDisplayRow `json:"-"`
	NextIndex int                  `json:"-"`
}

func (rows *ActivityDisplayRows) Next() bool {
	rows.NextIndex++
	return rows.NextIndex <= len(rows.RowData)
}
func (rows *ActivityDisplayRows) Scan(destinations ...any) error {
	return rows.RowData[rows.NextIndex-1].Scan(destinations...)
}
func (*ActivityDisplayRows) Close()     {}
func (*ActivityDisplayRows) Err() error { return nil }

type ActivityDisplayTx struct {
	pgx.Tx
	Rows    []ActivityDisplayRow `json:"-"`
	Total   ActivityDisplayRow   `json:"-"`
	Queries *[]string            `json:"-"`
}

func (tx ActivityDisplayTx) Query(_ context.Context, query string, _ ...any) (pgx.Rows, error) {
	if tx.Queries != nil {
		*tx.Queries = append(*tx.Queries, query)
	}
	return &ActivityDisplayRows{RowData: tx.Rows}, nil
}
func (tx ActivityDisplayTx) QueryRow(_ context.Context, query string, _ ...any) pgx.Row {
	if tx.Queries != nil {
		*tx.Queries = append(*tx.Queries, query)
	}
	return tx.Total
}
