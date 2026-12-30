package common_test

import (
	"context"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"strings"
	"sync"
	"testing"
	"time"

	apiapp "github.com/erhhung/workouts-explorer/api"
	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	apitestutil "github.com/erhhung/workouts-explorer/api/internal/testsupport"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/getkin/kin-openapi/openapi3"
	"github.com/jackc/pgx/v5/pgproto3"
	"github.com/jackc/pgx/v5/pgxpool"
)

type preferenceResult struct {
	oids    []uint32
	rows    [][]any
	command string
}

// This fixture speaks PostgreSQL only over net.Pipe. It cannot contact a database.
func preferencePool(t *testing.T, query func(string) preferenceResult) *pgxpool.Pool {
	t.Helper()
	cfg, err := pgxpool.ParseConfig("postgresql://fixture@127.0.0.1/fixture?sslmode=disable&default_query_exec_mode=simple_protocol")
	if err != nil {
		t.Fatal(err)
	}
	cfg.MaxConns = 1
	var mu sync.Mutex
	var sockets []net.Conn
	var servers sync.WaitGroup
	cfg.ConnConfig.DialFunc = func(context.Context, string, string) (net.Conn, error) {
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
				request, ok := message.(*pgproto3.Query)
				if !ok {
					return
				}
				result := query(request.String)
				command := result.command
				switch {
				case strings.HasPrefix(request.String, "begin"):
					command, status = "BEGIN", 'T'
				case request.String == "commit":
					command, status = "COMMIT", 'I'
				case request.String == "rollback":
					command, status = "ROLLBACK", 'I'
				default:
					if command == "" {
						command = fmt.Sprintf("SELECT %d", len(result.rows))
						fields := make([]pgproto3.FieldDescription, len(result.oids))
						for index, oid := range result.oids {
							fields[index] = pgproto3.FieldDescription{DataTypeOID: oid, DataTypeSize: -1}
						}
						backend.Send(&pgproto3.RowDescription{Fields: fields})
						for _, row := range result.rows {
							values := make([][]byte, len(row))
							for index, value := range row {
								if value != nil {
									values[index] = []byte(fmt.Sprint(value))
								}
							}
							backend.Send(&pgproto3.DataRow{Values: values})
						}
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
	pool, err := pgxpool.NewWithConfig(context.Background(), cfg)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		mu.Lock()
		for _, socket := range sockets {
			_ = socket.Close()
		}
		mu.Unlock()
		pool.Close()
		servers.Wait()
	})
	return pool
}

func preferenceSession(role string) preferenceResult {
	var account any
	if role == "user" {
		account = "33333333-3333-4333-8333-333333333333"
	}
	return preferenceResult{
		oids: []uint32{2950, 2950, 2950, 25, 25, 25, 25, 25, 1184, 25, 25},
		rows: [][]any{{"11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222", account, role, "fixture", "fixture@example.test", "fixture@example.test", "Fixture", "2099-01-01 00:00:00+00", nil, "bearer"}},
	}
}

func preferenceCall(t *testing.T, method, path, body string) apitestutil.EndpointCall {
	t.Helper()
	// A syntactically valid synthetic bearer; the in-memory fixture resolves its session.
	call := apitestutil.CallEndpoint(method, path, body, strings.Repeat("A", 43), "")
	ctx, cancel := context.WithTimeout(call.Request.Context(), 5*time.Second)
	call.Request = call.Request.WithContext(ctx)
	t.Cleanup(cancel)
	return call
}

func TestPreferenceHandlersExcludePageSizeAndRejectPatches(t *testing.T) {
	for _, role := range []string{"user", "administrator"} {
		for _, legacy := range []bool{false, true} {
			t.Run(fmt.Sprintf("%s/legacy-routine=%t", role, legacy), func(t *testing.T) {
				theme := "dark"
				reads, writes := 0, 0
				pool := preferencePool(t, func(query string) preferenceResult {
					if strings.Contains(query, "page_size") || strings.Contains(query, "pageSize") {
						t.Errorf("account page size leaked into SQL: %s", query)
					}
					switch {
					case strings.Contains(query, "FROM app.sessions s"):
						return preferenceSession(role)
					case strings.Contains(query, "admin_console_preferences("):
						const projection = "SELECT theme,units,timezone,clock_format,date_format,initialized FROM app."
						if !strings.HasPrefix(query, projection) {
							t.Errorf("admin routine must project six named columns: %s", query)
						}
						if strings.Contains(query, "update_admin_console_preferences(") {
							writes++
							if !strings.Contains(query, `\x`+hex.EncodeToString([]byte(`{"theme":"light"}`))) {
								t.Errorf("retained theme patch missing: %s", query)
							}
							theme = "light"
						} else {
							reads++
						}
						// Model projection from both seven- and six-column routine results.
						routine := map[string]any{"theme": theme, "units": "metric", "timezone": "UTC", "clock_format": "24h", "date_format": "dd/mm/yyyy", "initialized": "t"}
						if legacy {
							routine["page_size"] = 100
						}
						var row []any
						columns := strings.TrimSuffix(strings.TrimPrefix(projection, "SELECT "), " FROM app.")
						for _, column := range strings.Split(columns, ",") {
							row = append(row, routine[column])
						}
						return preferenceResult{oids: []uint32{25, 25, 25, 25, 25, 16}, rows: [][]any{row}}
					case strings.HasPrefix(query, "SELECT theme,units,timezone,first_weekday"):
						reads++
						return preferenceResult{
							oids: []uint32{25, 25, 25, 25, 25, 1009, 25, 16, 16, 23, 1009, 25, 16, 23},
							rows: [][]any{{theme, "metric", "UTC", "monday", "24h", "{date,heart-rate}", "last-7-days", "f", "t", 3, "{}", "dd/mm/yyyy", "t", 2}},
						}
					case strings.HasPrefix(query, "UPDATE app.preferences SET"):
						writes++
						if !strings.Contains(query, "theme= 'light'") && !strings.Contains(query, "theme='light'") {
							t.Errorf("retained theme update missing: %s", query)
						}
						if !strings.Contains(query, "max_concurrent_uploads=") || !strings.Contains(query, "date_format=") {
							t.Errorf("retained preferences missing from update: %s", query)
						}
						theme = "light"
						return preferenceResult{command: "UPDATE 1"}
					default:
						if !strings.HasPrefix(query, "begin") && query != "commit" && query != "rollback" && !strings.HasPrefix(query, "SELECT set_config('app.account_id'") {
							t.Errorf("unexpected preference SQL: %s", query)
						}
						return preferenceResult{}
					}
				})
				server := apiapp.NewServer(&apicore.Server{DB: pool, Config: config.API{PageSizeMaximum: 25}})
				path := "/api/me/preferences"
				if role == "administrator" {
					path = "/api/admin/me/preferences"
				}
				handler := generated.Handler(server)
				for _, method := range []string{http.MethodGet, http.MethodPatch, http.MethodGet} {
					body := ""
					if method == http.MethodPatch {
						body = `{"theme":"light"}`
					}
					call := preferenceCall(t, method, path, body)
					handler.ServeHTTP(call.Recorder, call.Request)
					if call.Recorder.Code != http.StatusOK {
						t.Fatalf("%s: %d %s", method, call.Recorder.Code, call.Recorder.Body.String())
					}
					var value map[string]any
					if err := json.Unmarshal(call.Recorder.Body.Bytes(), &value); err != nil {
						t.Fatal(err)
					}
					if _, exists := value["pageSize"]; exists {
						t.Fatal("account response exposes browser-local pageSize")
					}
					if value["theme"] != theme || value["dateFormat"] != "dd/mm/yyyy" || value["initialized"] != true {
						t.Fatalf("retained preferences changed: %v", value)
					}
					apitestutil.ValidateRecordedResponse(t, method, path, call.Recorder)
				}
				beforeReads, beforeWrites := reads, writes
				for _, body := range []string{`{"pageSize":10}`, `{"pageSize":25}`, `{"pageSize":50}`, `{"pageSize":75}`, `{"pageSize":100}`, `{"pageSize":null}`, `{"theme":"dark","pageSize":25}`} {
					call := preferenceCall(t, http.MethodPatch, path, body)
					handler.ServeHTTP(call.Recorder, call.Request)
					if call.Recorder.Code != http.StatusBadRequest {
						t.Fatalf("removed preference accepted %s: %d %s", body, call.Recorder.Code, call.Recorder.Body.String())
					}
				}
				if reads != beforeReads || writes != beforeWrites || writes != 1 {
					t.Fatalf("rejected page-size patches accessed preferences: reads=%d writes=%d", reads, writes)
				}
			})
		}
	}
}

func TestPreferenceRouterRejectsRemovedPageSize(t *testing.T) {
	handler := apitestutil.TestHandler(t)
	for _, path := range []string{"/api/me/preferences", "/api/admin/me/preferences"} {
		for _, body := range []string{`{"pageSize":10}`, `{"pageSize":null}`} {
			call := apitestutil.CallEndpoint(http.MethodPatch, path, body, "", "")
			handler.ServeHTTP(call.Recorder, call.Request)
			if call.Recorder.Code != http.StatusBadRequest {
				t.Fatalf("router accepted %s %s: %d %s", path, body, call.Recorder.Code, call.Recorder.Body.String())
			}
		}
	}
}

func TestWorkoutDefaultPageSizeUsesConfiguration(t *testing.T) {
	for _, test := range []struct {
		rows, maximum int
		explicit      *int
		want, status  int
	}{
		{0, 0, nil, 25, 200}, {10, 100, nil, 10, 200}, {50, 100, nil, 50, 200},
		{100, 25, nil, 25, 200}, {10, 100, intPointer(15), 15, 200},
		{10, 25, intPointer(50), 0, 400}, {50, 100, intPointer(0), 0, 400},
	} {
		t.Run(fmt.Sprintf("rows=%d/max=%d/explicit=%v", test.rows, test.maximum, test.explicit), func(t *testing.T) {
			queriedWorkouts := false
			pool := preferencePool(t, func(query string) preferenceResult {
				if strings.Contains(query, "page_size") {
					t.Errorf("workout read depends on removed account column: %s", query)
				}
				switch {
				case strings.Contains(query, "FROM app.sessions s"):
					return preferenceSession("user")
				case strings.HasPrefix(query, "SELECT timezone,first_weekday FROM app.preferences"):
					return preferenceResult{oids: []uint32{25, 25}, rows: [][]any{{"UTC", "monday"}}}
				case strings.HasPrefix(query, "SELECT count(*)::bigint,trim_scale"):
					return preferenceResult{oids: []uint32{20, 25, 25, 25, 25, 25, 25}, rows: [][]any{{0, nil, nil, nil, nil, nil, nil}}}
				case strings.Contains(query, "LIMIT "):
					queriedWorkouts = true
					if !strings.Contains(strings.Join(strings.Fields(strings.ReplaceAll(query, "'", "")), " "), fmt.Sprintf("LIMIT %d OFFSET", test.want)) {
						t.Errorf("configured page size not used in query (want %d): %s", test.want, query)
					}
				}
				return preferenceResult{}
			})
			cfg := config.API{PageSizeMaximum: test.maximum}
			if test.rows != 0 {
				users := config.DefaultUsers()
				users.DefaultPreferences.TableRowsPerPage = test.rows
				cfg.Users = &users
			}
			server := apiapp.NewServer(&apicore.Server{DB: pool, Config: cfg})
			call := preferenceCall(t, http.MethodGet, "/api/workouts?dateRangeEnum=this-month", "")
			shortcut := generated.ThisMonth
			server.ListWorkouts(call.Recorder, call.Request, generated.ListWorkoutsParams{DateRangeEnum: &shortcut, PageSize: test.explicit})
			if call.Recorder.Code != test.status {
				t.Fatalf("status=%d want=%d body=%s", call.Recorder.Code, test.status, call.Recorder.Body.String())
			}
			if test.status == http.StatusOK {
				var response generated.WorkoutList
				if err := json.Unmarshal(call.Recorder.Body.Bytes(), &response); err != nil || response.Pagination.PageSize != test.want || !queriedWorkouts {
					t.Fatalf("workout pagination=%+v queried=%t err=%v", response.Pagination, queriedWorkouts, err)
				}
			} else if queriedWorkouts {
				t.Fatal("invalid explicit page size reached workout query")
			}
		})
	}
}

func intPointer(value int) *int { return &value }

func TestRegistrationDoesNotSeedAccountPageSize(t *testing.T) {
	for _, rows := range []int{10, 50} {
		t.Run(fmt.Sprint(rows), func(t *testing.T) {
			inserted := false
			pool := preferencePool(t, func(query string) preferenceResult {
				if strings.Contains(query, "page_size") {
					t.Errorf("registration writes browser-local page size: %s", query)
				}
				switch {
				case strings.Contains(query, "FROM app.consume_rate_limit("):
					return preferenceResult{oids: []uint32{16, 23}, rows: [][]any{{"t", 1}}}
				case strings.HasPrefix(query, "SELECT i.id,i.email,i.canonical_email"):
					return preferenceResult{oids: []uint32{2950, 25, 25}, rows: [][]any{{"44444444-4444-4444-8444-444444444444", "fixture@example.test", "fixture@example.test"}}}
				case strings.HasPrefix(query, "INSERT INTO app.preferences("):
					inserted = true
					for _, retained := range []string{"workout_columns", "initialized_at", "prefer_english_map_labels", "max_concurrent_uploads"} {
						if !strings.Contains(query, retained) {
							t.Errorf("registration lost %s", retained)
						}
					}
					return preferenceResult{command: "INSERT 0 1"}
				case strings.HasPrefix(query, "INSERT INTO app."):
					return preferenceResult{command: "INSERT 0 1"}
				case strings.HasPrefix(query, "UPDATE app."):
					return preferenceResult{command: "UPDATE 1"}
				default:
					if query != "begin" && query != "commit" && query != "rollback" && !strings.HasPrefix(query, "SELECT set_config('app.account_id'") {
						t.Errorf("unexpected registration SQL: %s", query)
					}
					return preferenceResult{}
				}
			})
			users := config.DefaultUsers()
			users.DefaultPreferences.TableRowsPerPage = rows
			server := apiapp.NewServer(&apicore.Server{
				DB: pool, Passwords: apicore.NewPasswordHasher(12),
				Config: config.API{Users: &users, RateLimitKey: []byte("synthetic-test-rate-limit-key")},
			})
			body := `{"token":"` + strings.Repeat("A", 43) + `","username":"fixtureuser","fullName":"Fixture User","password":"fixture password for registration","passwordConfirmation":"fixture password for registration","timezone":"America/Denver"}`
			call := preferenceCall(t, http.MethodPost, "/api/registrations", body)
			server.CreateRegistration(call.Recorder, call.Request)
			if call.Recorder.Code != http.StatusCreated || !inserted {
				t.Fatalf("registration status=%d seeded=%t body=%s", call.Recorder.Code, inserted, call.Recorder.Body.String())
			}
		})
	}
}

func TestPreferenceSchemasHaveNoPageSize(t *testing.T) {
	document, err := generated.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	written, err := openapi3.NewLoader().LoadFromData(apitestutil.OpenAPIDocument())
	if err != nil {
		t.Fatal(err)
	}
	for _, name := range []string{"Preferences", "PreferencesPatch", "AdminPreferences", "AdminPreferencesPatch"} {
		for _, spec := range []*openapi3.T{document, written} {
			schema := spec.Components.Schemas[name].Value
			if _, exists := schema.Properties["pageSize"]; exists || schema.AdditionalProperties.Has == nil || *schema.AdditionalProperties.Has {
				t.Fatalf("%s allows account page size", name)
			}
		}
		generatedJSON, _ := json.Marshal(document.Components.Schemas[name])
		writtenJSON, _ := json.Marshal(written.Components.Schemas[name])
		if string(generatedJSON) != string(writtenJSON) {
			t.Fatalf("%s generated/YAML schema drift", name)
		}
	}
	if document.Components.Schemas["Pagination"].Value.Properties["pageSize"] == nil {
		t.Fatal("query pagination page size was removed")
	}
}
