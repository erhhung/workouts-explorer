package api

import (
	"context"
	"errors"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5/pgxpool"
)

type BootstrapAdminOptions struct {
	Username               string
	Email                  string
	PasswordFile           string
	PasswordMin            int
	RotateExistingPassword bool
	AdoptAdminUsername     bool
}

func BootstrapAdmin(ctx context.Context, db *pgxpool.Pool, options BootstrapAdminOptions) error {
	if options.PasswordMin < 12 || options.PasswordMin > 64 {
		return errors.New("bootstrap password minimum is invalid")
	}
	username, canonicalUsernameValue, err := apicore.CanonicalUsername(options.Username)
	if err != nil || canonicalUsernameValue != apicore.AdminUsername {
		return errors.New("bootstrap administrator input is invalid")
	}
	username = apicore.AdminUsername
	if options.AdoptAdminUsername && options.RotateExistingPassword {
		return errors.New("identity adoption and password rotation must be separate operations")
	}
	tx, err := db.Begin(ctx)
	if err != nil {
		return errors.New("bootstrap administrator could not be created")
	}
	defer tx.Rollback(ctx)
	if _, err = tx.Exec(ctx, `SELECT pg_advisory_xact_lock(94722102)`); err != nil {
		return errors.New("bootstrap administrator could not be created")
	}
	rows, err := tx.Query(ctx, `SELECT p.id,p.canonical_username,p.canonical_email,CASE WHEN $1::boolean THEN p.password_hash ELSE '' END,p.disabled_at IS NULL FROM app.administrators a JOIN app.authentication_principals p ON p.id=a.principal_id`, options.AdoptAdminUsername || options.RotateExistingPassword)
	if err != nil {
		return errors.New("bootstrap administrator could not be created")
	}
	type existingAdmin struct {
		id                    uuid.UUID
		username, email, hash string
		active                bool
	}
	var existing []existingAdmin
	for rows.Next() {
		var admin existingAdmin
		if err := rows.Scan(&admin.id, &admin.username, &admin.email, &admin.hash, &admin.active); err != nil {
			rows.Close()
			return errors.New("bootstrap administrator could not be created")
		}
		existing = append(existing, admin)
	}
	rows.Close()
	if rows.Err() != nil {
		return errors.New("bootstrap administrator could not be created")
	}
	if len(existing) > 1 {
		return errors.New("bootstrap administrator does not match existing state")
	}
	if len(existing) == 1 && !options.AdoptAdminUsername && !options.RotateExistingPassword {
		if existing[0].username != apicore.AdminUsername {
			return errors.New("legacy administrator requires explicit identity adoption")
		}
		// Bootstrap creates a missing identity; existing credentials are not desired state.
		if err = tx.Commit(ctx); err != nil {
			return errors.New("bootstrap administrator could not be checked")
		}
		return nil
	}
	email, canonicalEmailValue, err := apicore.CanonicalEmail(options.Email)
	if err != nil {
		return errors.New("bootstrap administrator input is invalid")
	}
	password, err := apicore.ReadPrivateRegularFile(options.PasswordFile, 512)
	if err != nil {
		return errors.New("bootstrap password file must be a private regular file")
	}
	hasher := apicore.NewPasswordHasher(options.PasswordMin)
	if err := hasher.Validate(string(password)); err != nil {
		return errors.New("bootstrap administrator input is invalid")
	}
	if len(existing) == 1 {
		if !existing[0].active || (existing[0].username != canonicalUsernameValue && !options.AdoptAdminUsername) || existing[0].email != canonicalEmailValue {
			return errors.New("bootstrap administrator does not match existing state")
		}
		verified, _, verifyErr := hasher.Verify(ctx, string(password), existing[0].hash)
		if verifyErr != nil {
			return errors.New("bootstrap administrator could not be verified")
		}
		if !verified && options.AdoptAdminUsername {
			return errors.New("bootstrap administrator does not match existing state")
		}
		if existing[0].username != canonicalUsernameValue {
			result, err := tx.Exec(ctx, `UPDATE app.authentication_principals SET username='admin',canonical_username='admin',updated_at=transaction_timestamp() WHERE id=$1 AND password_hash=$2 AND disabled_at IS NULL`, existing[0].id, existing[0].hash)
			if err != nil || result.RowsAffected() != 1 {
				return errors.New("administrator identity transition failed; check for a reserved-name collision")
			}
			if _, err := tx.Exec(ctx, `UPDATE app.sessions SET revoked_at=transaction_timestamp() WHERE principal_id=$1 AND revoked_at IS NULL`, existing[0].id); err != nil {
				return errors.New("administrator identity sessions could not be revoked")
			}
			if _, err := tx.Exec(ctx, `INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,target_id) VALUES($1,$2,'administrator.username_reserved','administrator',$2)`, uuid.Must(uuid.NewV7()), existing[0].id); err != nil {
				return errors.New("administrator identity transition could not be audited")
			}
		}
		if !verified {
			hash, err := hasher.Hash(ctx, string(password))
			if err != nil {
				return errors.New("bootstrap administrator password could not be prepared")
			}
			if _, err = tx.Exec(ctx, `UPDATE app.authentication_principals SET password_hash=$1,updated_at=transaction_timestamp() WHERE id=$2`, hash, existing[0].id); err != nil {
				return errors.New("bootstrap administrator password could not be rotated")
			}
			if _, err = tx.Exec(ctx, `INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,target_id) VALUES($1,$2,'administrator.bootstrap_password_rotated','administrator',$2)`, uuid.Must(uuid.NewV7()), existing[0].id); err != nil {
				return errors.New("bootstrap administrator password could not be rotated")
			}
		}
		if err := tx.Commit(ctx); err != nil {
			return errors.New("bootstrap administrator could not be verified")
		}
		return nil
	}
	if len(existing) != 0 {
		return errors.New("bootstrap administrator does not match existing state")
	}
	id := uuid.Must(uuid.NewV7())
	hash, err := hasher.Hash(ctx, string(password))
	if err != nil {
		return errors.New("bootstrap administrator could not be created")
	}
	if _, err = tx.Exec(ctx, `INSERT INTO app.authentication_principals(id,role,username,canonical_username,email,canonical_email,canonicalization_version,password_hash,full_name) VALUES($1,'administrator',$2,$3,$4,$5,1,$6,'Administrator')`, id, username, canonicalUsernameValue, email, canonicalEmailValue, hash); err != nil {
		return errors.New("bootstrap administrator could not be created")
	}
	if _, err = tx.Exec(ctx, `INSERT INTO app.administrators(principal_id) VALUES($1)`, id); err != nil {
		return errors.New("bootstrap administrator could not be created")
	}
	if _, err = tx.Exec(ctx, `INSERT INTO app.audit_records(id,actor_principal_id,action,target_type,target_id) VALUES($2,$1,'administrator.bootstrapped','administrator',$1)`, id, uuid.Must(uuid.NewV7())); err != nil {
		return errors.New("bootstrap administrator could not be created")
	}
	if err := tx.Commit(ctx); err != nil {
		return errors.New("bootstrap administrator could not be created")
	}
	return nil
}
