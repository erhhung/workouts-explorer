package worker

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgproto3"
	"github.com/jackc/pgx/v5/pgxpool"
)

func TestRegularJobLoggingLifecycle(t *testing.T) {
	jobID := uuid.MustParse("abcdef12-0000-4000-8000-000000000001")
	parentID := uuid.MustParse("fedcba98-0000-4000-8000-000000000002")
	privateFailure := errors.New("private-error /private/source/path password=private-credential GPS=private-gps")
	for _, kind := range []string{
		"source-connection-check", "workout-deletion", "manual-ingest-source", "scheduled-ingest-source",
	} {
		for _, test := range []struct {
			name         string
			status       string
			outcomeErr   error
			executionErr error
			newAttempt   bool
			unknownClaim bool
			cancel       bool
			message      string
			level        string
			reason       string
		}{
			{name: "succeeded", status: "succeeded", message: "job processing completed", level: "INFO"},
			{name: "partial success", status: "partially-succeeded", message: "job processing completed", level: "INFO"},
			{name: "durable failure with nil return", status: "failed", message: "job processing failed", level: "ERROR"},
			{name: "execution failure", status: "failed", executionErr: privateFailure, message: "job processing failed", level: "ERROR"},
			{name: "canceled with nil return", status: "canceled", message: "job processing canceled", level: "INFO"},
			{name: "still running with nil return", status: "running", message: "job processing interrupted", level: "WARN", reason: "execution-incomplete"},
			{name: "recovered to queue", status: "queued", message: "job processing interrupted", level: "WARN", reason: "execution-incomplete"},
			{name: "interrupted", status: "running", executionErr: fmt.Errorf("%v: %w", privateFailure, errJobInterrupted), message: "job processing interrupted", level: "WARN", reason: "execution-incomplete"},
			{name: "lease lost", status: "running", executionErr: fmt.Errorf("%v: %w", privateFailure, errLeaseLost), message: "job processing interrupted", level: "WARN", reason: "execution-incomplete"},
			{name: "shutdown", status: "running", cancel: true, executionErr: context.Canceled, message: "job processing interrupted", level: "WARN", reason: "execution-incomplete"},
			{name: "replacement running", status: "running", newAttempt: true, message: "job processing interrupted", level: "WARN", reason: "execution-replaced"},
			{name: "replacement succeeded", status: "succeeded", newAttempt: true, message: "job processing interrupted", level: "WARN", reason: "execution-replaced"},
			{name: "replacement failed", status: "failed", newAttempt: true, message: "job processing interrupted", level: "WARN", reason: "execution-replaced"},
			{name: "claim context unavailable", status: "succeeded", unknownClaim: true, message: "job processing interrupted", level: "WARN", reason: "claim-context-unavailable"},
			{name: "outcome query failed", outcomeErr: privateFailure, executionErr: privateFailure, message: "job processing interrupted", level: "WARN", reason: "outcome-unavailable"},
			{name: "job removed", outcomeErr: pgx.ErrNoRows, message: "job processing interrupted", level: "WARN", reason: "outcome-unavailable"},
		} {
			t.Run(kind+"/"+test.name, func(t *testing.T) {
				var output bytes.Buffer
				ctx, cancel := context.WithCancel(context.Background())
				defer cancel()
				job := claimedJob{
					id: jobID, kind: kind, attempt: 2, logAttemptKnown: !test.unknownClaim,
					owner: "private-owner", sourceName: "private-source", sourceType: "private-source-type",
					lease: uuid.MustParse("12121212-0000-4000-8000-000000000003"),
				}
				if kind == "manual-ingest-source" || kind == "scheduled-ingest-source" {
					job.uiJobID = parentID
				}
				reads, executions := 0, 0
				runner := &Runner{
					logger: slog.New(slog.NewJSONHandler(&output, nil)),
					outcomeReader: func(readCtx context.Context, got claimedJob) (jobOutcome, error) {
						reads++
						if readCtx.Err() != nil || got.id != job.id || got.uiJobID != job.uiJobID {
							t.Fatalf("outcome read lost context or identity: err=%v job=%+v", readCtx.Err(), got)
						}
						if _, ok := readCtx.Deadline(); !ok {
							t.Fatal("outcome read has no cleanup deadline")
						}
						attempt := job.attempt
						if test.newAttempt {
							attempt++
						}
						return jobOutcome{status: test.status, failureCode: stringPointer("source-unavailable"), attempt: attempt}, test.outcomeErr
					},
				}
				results := ingestResults{
					FilesProcessed: 3, WorkoutsProcessed: 5, WorkoutsIngested: 4,
					FailedProcessing: []string{"/private/source/path/private-file.json"},
				}
				err := runner.executeLogged(ctx, job, func(context.Context, claimedJob) (executionResult, error) {
					executions++
					if strings.Count(output.String(), "job processing started") != 1 || strings.Count(output.String(), "\n") != 1 {
						t.Fatalf("start must precede execution: %s", output.String())
					}
					if test.cancel {
						cancel()
					}
					if kind == "manual-ingest-source" || kind == "scheduled-ingest-source" {
						return executionResult{ingest: &results}, test.executionErr
					}
					return executionResult{}, test.executionErr
				})
				if test.executionErr == nil && err != nil || test.executionErr != nil && !errors.Is(err, test.executionErr) {
					t.Fatalf("execution error identity changed: %v", err)
				}
				if test.executionErr != nil {
					var logged loggedExecutionError
					if !errors.As(err, &logged) {
						t.Fatalf("execution error is not marked logged: %v", err)
					}
				}
				runner.logCycleFailure(ctx, err)
				if executions != 1 || reads != 1 {
					t.Fatalf("executions=%d outcome reads=%d", executions, reads)
				}
				lines := strings.Split(strings.TrimSpace(output.String()), "\n")
				if len(lines) != 2 {
					t.Fatalf("want exactly one start and one terminal entry: %s", output.String())
				}
				started, terminal := decodeLogLine(t, lines[0]), decodeLogLine(t, lines[1])
				if started["msg"] != "job processing started" || started["level"] != "INFO" ||
					terminal["msg"] != test.message || terminal["level"] != test.level {
					t.Fatalf("incorrect lifecycle entries: %s", output.String())
				}
				for _, record := range []map[string]any{started, terminal} {
					wantParent := "ABCDEF12"
					if job.uiJobID != uuid.Nil {
						wantParent = "FEDCBA98"
						if record["child_id"] != "ABCDEF12" {
							t.Fatalf("missing child short ID: %v", record)
						}
					} else if _, ok := record["child_id"]; ok {
						t.Fatalf("top-level job has child ID: %v", record)
					}
					if record["job_id"] != job.id.String() || record["parent_id"] != wantParent || record["job_type"] != kind {
						t.Fatalf("incorrect machine or UI identity: %v", record)
					}
					for _, key := range []string{"ui_job_id", "parent_job_id", "owner", "source_name", "source_type"} {
						if _, ok := record[key]; ok {
							t.Fatalf("unexpected log attribute %q: %v", key, record)
						}
					}
				}
				for _, key := range []string{"duration_ms", "job_status", "results", "error"} {
					if _, ok := started[key]; ok {
						t.Fatalf("start includes terminal attribute %q: %v", key, started)
					}
				}
				if duration, ok := terminal["duration_ms"].(float64); !ok || duration < 0 {
					t.Fatalf("invalid execution duration: %v", terminal)
				}
				if test.outcomeErr == nil && terminal["job_status"] != test.status {
					t.Fatalf("durable status lost: %v", terminal)
				}
				if test.reason != "" && terminal["reason"] != test.reason {
					t.Fatalf("interruption reason=%v want %q", terminal["reason"], test.reason)
				}
				wantResults := job.uiJobID != uuid.Nil && !test.newAttempt && !test.unknownClaim && test.outcomeErr == nil &&
					(test.status == "succeeded" || test.status == "partially-succeeded" || test.status == "failed" || test.status == "canceled")
				if got, ok := terminal["results"]; ok != wantResults {
					t.Fatalf("results=%v want present=%t", got, wantResults)
				} else if ok {
					counts, ok := got.(map[string]any)
					if !ok || len(counts) != 3 || counts["files_processed"] != float64(3) ||
						counts["workouts_processed"] != float64(5) || counts["workouts_ingested"] != float64(4) {
						t.Fatalf("unexpected bounded result counts: %v", got)
					}
				}
				if test.status == "failed" && !test.newAttempt && terminal["failure_code"] != "source-unavailable" {
					t.Fatalf("durable failure code missing: %v", terminal)
				}
				for _, secret := range []string{"private-", "/private/", "password=", "GPS=", job.lease.String(), "config_envelope", "lease_token"} {
					if strings.Contains(output.String(), secret) {
						t.Fatalf("log exposes %q: %s", secret, output.String())
					}
				}
				if errors.Is(test.executionErr, errJobInterrupted) && job.uiJobID != uuid.Nil {
					if _, ok := runner.interruptedIngests[job.id]; !ok {
						t.Fatal("interrupted ingest cancellation tracking was lost")
					}
				}
			})
		}
	}
}

func TestRegularJobLoggingClaimMetadata(t *testing.T) {
	jobID, accountID, parentID := uuid.New(), uuid.New(), uuid.New()
	for _, kind := range []string{"source-connection-check", "workout-deletion", "manual-ingest-source", "scheduled-ingest-source"} {
		t.Run(kind, func(t *testing.T) {
			claim := regularLoggingQuery{contains: []string{"claim_next_worker_job("}, oids: []uint32{2950, 2950, 25}, rows: [][]string{{jobID.String(), accountID.String(), kind}}}
			steps := []regularLoggingQuery{{contains: []string{"begin"}}}
			switch kind {
			case "source-connection-check":
				claim.contains = []string{"claim_next_source_check("}
			case "workout-deletion":
				claim.contains = []string{"claim_next_workout_deletion("}
			default:
				steps = append(steps, regularLoggingQuery{contains: []string{"claim_next_workout_deletion("}, oids: []uint32{2950, 2950, 25}})
			}
			steps = append(steps, claim)
			isChild := kind == "manual-ingest-source" || kind == "scheduled-ingest-source"
			if isChild {
				steps = append(steps, regularLoggingQuery{
					contains: []string{"SELECT parameters,attempt,parent_job_id", "account_id=", accountID.String(), jobID.String()},
					oids:     []uint32{3802, 23, 2950}, rows: [][]string{{`{"sourceId":"0123456789ABCDEF0123456789ABCDEF","generation":1,"mode":"incremental"}`, "2", parentID.String()}},
				})
			}
			steps = append(steps, regularLoggingQuery{contains: []string{"commit"}})
			if !isChild {
				steps = append(steps,
					regularLoggingQuery{contains: []string{"begin"}},
					regularLoggingQuery{contains: []string{"set_config('app.account_id'", accountID.String()}},
					regularLoggingQuery{contains: []string{"SELECT COALESCE(parent_job_id,id),attempt", "account_id=", accountID.String(), "lease_token=", "worker_id=", "status='running'"}, oids: []uint32{2950, 23}, rows: [][]string{{jobID.String(), "2"}}},
					regularLoggingQuery{contains: []string{"rollback"}},
				)
			}
			steps = append(steps,
				regularLoggingQuery{contains: []string{"begin"}},
				regularLoggingQuery{contains: []string{"set_config('app.account_id'", accountID.String()}},
				regularLoggingQuery{contains: []string{"SELECT status,failure_code,attempt", "account_id=", accountID.String(), jobID.String()}, oids: []uint32{25, 25, 23}, rows: [][]string{{"succeeded", "", "2"}}},
				regularLoggingQuery{contains: []string{"rollback"}},
			)
			pool := regularLoggingPool(t, steps)
			var output bytes.Buffer
			runner := &Runner{db: pool, logger: slog.New(slog.NewJSONHandler(&output, nil)), workerID: "logging-test", checksOnly: kind == "source-connection-check", leaseDuration: defaultLease}
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			job, err := runner.claimNext(ctx)
			if err != nil {
				t.Fatal(err)
			}
			runner.loadJobLogContext(ctx, &job)
			wantParent := jobID
			if isChild {
				wantParent = parentID
				if job.mode != ingestIncremental || job.paramsErr != nil {
					t.Fatalf("ingest claim parameters changed: %+v", job)
				}
			}
			if job.uiJobID != wantParent || job.attempt != 2 || !job.logAttemptKnown {
				t.Fatalf("claim identity or attempt not captured: %+v", job)
			}
			if err := runner.executeLogged(ctx, job, func(context.Context, claimedJob) (executionResult, error) { return executionResult{}, nil }); err != nil {
				t.Fatal(err)
			}
			if strings.Count(output.String(), "\n") != 2 || !strings.Contains(output.String(), "job processing completed") {
				t.Fatalf("claim did not produce a bounded lifecycle pair: %s", output.String())
			}
		})
	}
}

func TestRegularJobLoggingIdlePolls(t *testing.T) {
	for _, checksOnly := range []bool{false, true} {
		t.Run(fmt.Sprintf("checksOnly=%t", checksOnly), func(t *testing.T) {
			var steps []regularLoggingQuery
			for range 3 {
				steps = append(steps,
					regularLoggingQuery{contains: []string{"reconcile_workout_deletion_cancellations()"}},
					regularLoggingQuery{contains: []string{"begin"}},
				)
				if checksOnly {
					steps = append(steps, regularLoggingQuery{contains: []string{"claim_next_source_check("}, oids: []uint32{2950, 2950, 25}})
				} else {
					steps = append(steps,
						regularLoggingQuery{contains: []string{"claim_next_workout_deletion("}, oids: []uint32{2950, 2950, 25}},
						regularLoggingQuery{contains: []string{"claim_next_worker_job("}, oids: []uint32{2950, 2950, 25}},
					)
				}
				steps = append(steps, regularLoggingQuery{contains: []string{"commit"}})
			}
			var output bytes.Buffer
			runner := &Runner{db: regularLoggingPool(t, steps), logger: slog.New(slog.NewJSONHandler(&output, nil)), checksOnly: checksOnly}
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			for range 3 {
				worked, err := runner.RunOnce(ctx)
				if worked || err != nil {
					t.Fatalf("idle poll worked=%t err=%v", worked, err)
				}
			}
			if output.Len() != 0 {
				t.Fatalf("idle polls emitted logs: %s", output.String())
			}
		})
	}
}

func TestRegularJobLoggingUnavailableClaimContextDoesNotAbandonExecution(t *testing.T) {
	job := claimedJob{id: uuid.New(), accountID: uuid.New(), lease: uuid.New(), kind: "source-connection-check"}
	steps := []regularLoggingQuery{
		{contains: []string{"begin"}},
		{contains: []string{"set_config('app.account_id'", job.accountID.String()}},
		{contains: []string{"SELECT COALESCE(parent_job_id,id),attempt", "account_id=", "lease_token="}, oids: []uint32{2950, 23}},
		{contains: []string{"rollback"}},
	}
	var output bytes.Buffer
	runner := &Runner{
		db: regularLoggingPool(t, steps), logger: slog.New(slog.NewJSONHandler(&output, nil)), workerID: "logging-test",
		outcomeReader: func(context.Context, claimedJob) (jobOutcome, error) {
			return jobOutcome{status: "succeeded", attempt: 2}, nil
		},
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	runner.loadJobLogContext(ctx, &job)
	if job.uiJobID != job.id || job.logAttemptKnown {
		t.Fatalf("unavailable claim context changed identity or established ownership: %+v", job)
	}
	executions := 0
	if err := runner.executeLogged(ctx, job, func(context.Context, claimedJob) (executionResult, error) {
		executions++
		return executionResult{}, nil
	}); err != nil {
		t.Fatal(err)
	}
	lines := strings.Split(strings.TrimSpace(output.String()), "\n")
	if executions != 1 || len(lines) != 3 {
		t.Fatalf("missing metadata abandoned execution or duplicated logs: executions=%d logs=%s", executions, output.String())
	}
	warning, start, terminal := decodeLogLine(t, lines[0]), decodeLogLine(t, lines[1]), decodeLogLine(t, lines[2])
	if warning["msg"] != "job logging context unavailable" || warning["error"] != "job metadata unavailable" ||
		start["msg"] != "job processing started" || terminal["msg"] != "job processing interrupted" ||
		terminal["reason"] != "claim-context-unavailable" {
		t.Fatalf("missing context fallback is inaccurate: %s", output.String())
	}
	for _, record := range []map[string]any{warning, start, terminal} {
		if record["job_id"] != job.id.String() || record["parent_id"] != strings.ToUpper(job.id.String()[:8]) {
			t.Fatalf("fallback log lost machine or short ID: %v", record)
		}
	}
}

func TestRegularJobLoggingErrorCategories(t *testing.T) {
	for _, test := range []struct {
		err  error
		want string
	}{
		{errJobInterrupted, "job execution interrupted"},
		{errLeaseLost, "job lease lost"},
		{errCancellationRequested, "job cancellation requested"},
		{context.Canceled, "operation canceled"},
		{context.DeadlineExceeded, "operation timed out"},
		{pgx.ErrNoRows, "job metadata unavailable"},
		{errors.New("private-path password=private-credential"), "worker operation failed"},
	} {
		if got := jobLogError(fmt.Errorf("private-wrapper: %w", test.err)); got != test.want {
			t.Errorf("category=%q want %q", got, test.want)
		}
	}
	var output bytes.Buffer
	runner := &Runner{logger: slog.New(slog.NewJSONHandler(&output, nil))}
	runner.logCycleFailure(context.Background(), errors.New("private-path password=private-credential"))
	if record := decodeLogLine(t, strings.TrimSpace(output.String())); record["error"] != "worker operation failed" {
		t.Fatalf("cycle failure was not redacted: %s", output.String())
	}
}

func TestRegularJobLoggingExistingIngestWarnings(t *testing.T) {
	job := claimedJob{id: uuid.New(), uiJobID: uuid.New(), accountID: uuid.New(), kind: "manual-ingest-source"}
	for _, test := range []struct {
		name    string
		begins  int
		message string
		code    string
		run     func(context.Context, *Runner)
	}{
		{name: "source file failure", begins: 1, message: "durable source file failure log unavailable", run: func(ctx context.Context, runner *Runner) {
			runner.recordSourceFileFailureLogBestEffort(ctx, job, uuid.New())
		}},
		{name: "completion diagnostic", begins: 2, message: "durable ingest diagnostic unavailable", code: "ingest-completed", run: func(ctx context.Context, runner *Runner) {
			if _, err := runner.finishJob(ctx, job, "succeeded", nil); err == nil {
				t.Error("database failure was not preserved")
			}
		}},
		{name: "failure diagnostic", begins: 1, message: "durable ingest diagnostic unavailable", code: "ingest-failed", run: func(ctx context.Context, runner *Runner) {
			runner.recordDiagnosticsBestEffort(ctx, job, "ingest-failed", map[string]any{"operation": "finalize"})
		}},
	} {
		t.Run(test.name, func(t *testing.T) {
			steps := make([]regularLoggingQuery, test.begins)
			for i := range steps {
				steps[i] = regularLoggingQuery{contains: []string{"begin"}, errorMessage: "private-query-error /private/source/path password=private-credential"}
			}
			var output bytes.Buffer
			runner := &Runner{db: regularLoggingPool(t, steps), logger: slog.New(slog.NewJSONHandler(&output, nil))}
			ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
			defer cancel()
			test.run(ctx, runner)
			if strings.Count(output.String(), "\n") != 1 || strings.Contains(output.String(), "private-") || strings.Contains(output.String(), "/private/") {
				t.Fatalf("warning duplicated or exposed raw errors: %s", output.String())
			}
			record := decodeLogLine(t, strings.TrimSpace(output.String()))
			if record["msg"] != test.message || record["job_id"] != job.id.String() || record["error"] != "worker operation failed" ||
				record["parent_id"] != strings.ToUpper(job.uiJobID.String()[:8]) || record["child_id"] != strings.ToUpper(job.id.String()[:8]) {
				t.Fatalf("warning lost identity or redaction: %v", record)
			}
			if test.code != "" && record["code"] != test.code {
				t.Fatalf("diagnostic code changed: %v", record)
			}
		})
	}
}

type regularLoggingQuery struct {
	contains     []string
	oids         []uint32
	rows         [][]string
	errorMessage string
	before       func()
	nullColumns  []int
}

// Exercise the real claim/read paths over an in-memory PostgreSQL protocol peer.
// No socket listener or database is involved.
func regularLoggingPool(t *testing.T, steps []regularLoggingQuery) *pgxpool.Pool {
	t.Helper()
	config, err := pgxpool.ParseConfig("postgresql://fixture@127.0.0.1/fixture?sslmode=disable&default_query_exec_mode=simple_protocol")
	if err != nil {
		t.Fatal(err)
	}
	config.MaxConns = 1
	var mu sync.Mutex
	next := 0
	var sockets []net.Conn
	var servers sync.WaitGroup
	config.ConnConfig.DialFunc = func(context.Context, string, string) (net.Conn, error) {
		client, server := net.Pipe()
		mu.Lock()
		sockets = append(sockets, client, server)
		mu.Unlock()
		servers.Go(func() {
			defer server.Close()
			backend := pgproto3.NewBackend(server, server)
			if _, err := backend.ReceiveStartupMessage(); err != nil {
				return
			}
			backend.Send(&pgproto3.AuthenticationOk{})
			backend.Send(&pgproto3.ParameterStatus{Name: "server_version", Value: "17.0"})
			backend.Send(&pgproto3.ParameterStatus{Name: "client_encoding", Value: "UTF8"})
			backend.Send(&pgproto3.ParameterStatus{Name: "standard_conforming_strings", Value: "on"})
			backend.Send(&pgproto3.ReadyForQuery{TxStatus: 'I'})
			if backend.Flush() != nil {
				return
			}
			status := byte('I')
			for {
				message, err := backend.Receive()
				if err != nil {
					return
				}
				query, ok := message.(*pgproto3.Query)
				if !ok {
					return
				}
				mu.Lock()
				index := next
				next++
				mu.Unlock()
				if index >= len(steps) {
					t.Errorf("unexpected query: %s", query.String)
					return
				}
				step := steps[index]
				if step.before != nil {
					step.before()
				}
				for _, part := range step.contains {
					if !strings.Contains(query.String, part) {
						t.Errorf("query %d missing %q: %s", index, part, query.String)
						return
					}
				}
				if strings.Contains(query.String, "retry_of_job_id") || strings.Contains(query.String, "read_worker_job_log_context") {
					t.Errorf("logging query reads retry ancestry or private context: %s", query.String)
					return
				}
				if step.errorMessage != "" {
					backend.Send(&pgproto3.ErrorResponse{Severity: "ERROR", Code: "XX000", Message: step.errorMessage})
					backend.Send(&pgproto3.ReadyForQuery{TxStatus: status})
					if backend.Flush() != nil {
						return
					}
					continue
				}
				command := fmt.Sprintf("SELECT %d", len(step.rows))
				switch query.String {
				case "begin":
					command, status = "BEGIN", 'T'
				case "commit":
					command, status = "COMMIT", 'I'
				case "rollback":
					command, status = "ROLLBACK", 'I'
				default:
					fields := make([]pgproto3.FieldDescription, len(step.oids))
					for i, oid := range step.oids {
						fields[i] = pgproto3.FieldDescription{DataTypeOID: oid, DataTypeSize: -1}
					}
					backend.Send(&pgproto3.RowDescription{Fields: fields})
					for _, row := range step.rows {
						values := make([][]byte, len(row))
						for i, value := range row {
							values[i] = []byte(value)
						}
						for _, index := range step.nullColumns {
							values[index] = nil
						}
						backend.Send(&pgproto3.DataRow{Values: values})
					}
				}
				backend.Send(&pgproto3.CommandComplete{CommandTag: []byte(command)})
				backend.Send(&pgproto3.ReadyForQuery{TxStatus: status})
				if backend.Flush() != nil {
					return
				}
			}
		})
		return client, nil
	}
	pool, err := pgxpool.NewWithConfig(context.Background(), config)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		pool.Close()
		mu.Lock()
		for _, socket := range sockets {
			_ = socket.Close()
		}
		mu.Unlock()
		servers.Wait()
		if next != len(steps) {
			t.Errorf("executed %d queries, want %d", next, len(steps))
		}
	})
	return pool
}
