package common

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

func DecodeOSMCommand(r *http.Request, target any) bool {
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	return decoder.Decode(target) == nil && decoder.Decode(&struct{}{}) == io.EOF
}

func FenceOSMAdministrator(ctx context.Context, tx pgx.Tx, sessionID uuid.UUID) error {
	var active bool
	err := tx.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM app.sessions s JOIN app.authentication_principals p ON p.id=s.principal_id WHERE s.id=$1
        AND p.role='administrator' AND p.disabled_at IS NULL AND s.revoked_at IS NULL AND s.expires_at>clock_timestamp() FOR SHARE OF s,p)`, sessionID).Scan(&active)
	if err == nil && !active {
		err = errors.New("administrator session expired")
	}
	return err
}
