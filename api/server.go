package api

import (
	"bytes"
	"context"
	_ "embed"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"time"

	"github.com/erhhung/workouts-explorer/api/generated"
	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"github.com/erhhung/workouts-explorer/internal/config"
	"github.com/erhhung/workouts-explorer/internal/database"
	"github.com/erhhung/workouts-explorer/internal/osm"
	"github.com/erhhung/workouts-explorer/internal/sourcecrypto"
	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/go-chi/chi/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	nethttpmiddleware "github.com/oapi-codegen/nethttp-middleware"
	"github.com/swaggest/swgui"
	"github.com/swaggest/swgui/v5emb"
	"go.opentelemetry.io/contrib/instrumentation/net/http/otelhttp"
)

//go:embed openapi.yaml
var openAPIDocument []byte

//go:embed swagger-session.js
var swaggerSessionInterceptor string

func NewHandler(cfg config.API, db *pgxpool.Pool, logger *slog.Logger) (http.Handler, error) {
	return NewHandlerContext(context.Background(), cfg, db, logger)
}

func NewHandlerContext(ctx context.Context, cfg config.API, db *pgxpool.Pool, logger *slog.Logger) (http.Handler, error) {
	cfg.MapTiles = cfg.MapTiles.WithDefaults()
	if err := cfg.MapTiles.Validate(); err != nil {
		return nil, err
	}
	spec, err := generated.GetSwagger()
	if err != nil {
		return nil, fmt.Errorf("load embedded OpenAPI document: %w", err)
	}
	spec.Servers = nil

	swagger := v5emb.NewHandlerWithConfig(swgui.Config{
		Title:       "Workouts Explorer API",
		SwaggerJSON: "/api/openapi.yaml",
		BasePath:    "/swagger",
		SettingsUI: map[string]string{
			"requestInterceptor":   swaggerSessionInterceptor,
			"persistAuthorization": "false",
		},
	})
	sender, err := apicore.NewSMTPSender(cfg.SMTP)
	if err != nil {
		return nil, fmt.Errorf("configure SMTP: %w", err)
	}
	delivery := apicore.NewDeliveryService(sender)
	go func() {
		<-ctx.Done()
		delivery.Close()
	}()
	sourceKeys, err := sourcecrypto.LoadKeyring(cfg.SourceKeyringFile)
	if err != nil {
		delivery.Close()
		return nil, fmt.Errorf("configure source encryption: %w", err)
	}
	diagnostics, err := apicore.NewCoverageDiagnosticService(ctx, cfg.CoverageDiagnostics)
	if err != nil {
		delivery.Close()
		return nil, err
	}
	server := NewServer(&apicore.Server{Config: cfg, DB: db, TileContext: ctx, Swagger: swagger, Passwords: apicore.NewPasswordHasher(cfg.PasswordMinimum), Delivery: delivery, Avatars: apicore.NewAvatarService(), SourceKeys: sourceKeys, Diagnostics: diagnostics})
	server.StorageUsage = &osm.StorageUsageReader{PrometheusURL: cfg.OSMPrometheusURL, SelectorLabels: cfg.OSMStorageSelectorLabels, Databases: cfg.OSMStorageDatabases}
	apicore.StartSecurityMaintenance(ctx, db, logger)
	csp, err := swaggerContentSecurityPolicy(swagger)
	if err != nil {
		return nil, err
	}
	server.MapTiles()

	router := chi.NewRouter()
	router.Use(apicore.RequestID)
	router.Use(func(next http.Handler) http.Handler {
		return otelhttp.NewHandler(next, "http.request")
	})
	router.Use(apicore.AccessLog(logger))
	router.Use(securityHeaders(csp))
	router.Use(func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if strings.HasPrefix(r.URL.Path, "/api/maps/") &&
				(strings.Contains(r.URL.Path, "/route-tiles/") || strings.Contains(r.URL.Path, "/coverage-tiles/")) {
				apicore.PrivateTileHeaders(w)
			}
			next.ServeHTTP(w, r)
		})
	})
	router.Handle("/swagger/*", swagger)
	// The streaming route owns its byte budget and deadline; JSON middleware
	// would otherwise buffer private file bodies before authentication.
	router.Put("/api/uploads/{sessionId}/files/{fileId}", func(w http.ResponseWriter, r *http.Request) {
		var csrf *string
		if value := r.Header.Get("X-CSRF-Token"); value != "" {
			csrf = &value
		}
		server.TransferWorkoutUploadFile(w, r, chi.URLParam(r, "sessionId"), chi.URLParam(r, "fileId"), generated.TransferWorkoutUploadFileParams{XCSRFToken: csrf})
	})

	validated := chi.NewRouter()
	validated.Use(requestBodyLimit(config.MaxRequestBodyBytes))
	validated.Use(requireJSONContentType)
	validated.Use(requireValidJSONSyntax)
	validated.Use(nethttpmiddleware.OapiRequestValidatorWithOptions(spec, &nethttpmiddleware.Options{
		Options: openapi3filter.Options{
			// Handlers apply bearer precedence and role checks after contract validation.
			AuthenticationFunc: func(context.Context, *openapi3filter.AuthenticationInput) error { return nil },
		},
		ErrorHandlerWithOpts: func(_ context.Context, err error, w http.ResponseWriter, r *http.Request, options nethttpmiddleware.ErrorHandlerOpts) {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				apicore.WriteProblem(w, r, http.StatusRequestEntityTooLarge, "Content Too Large", "request body exceeds the allowed size")
				return
			}
			apicore.WriteProblem(w, r, options.StatusCode, http.StatusText(options.StatusCode), "request does not match the API contract")
		},
	}))
	generated.HandlerFromMux(server, validated)
	router.Mount("/", validated)
	return router, nil
}

func requireValidJSONSyntax(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodPost && r.Method != http.MethodPatch && r.Method != http.MethodPut {
			next.ServeHTTP(w, r)
			return
		}
		body, err := io.ReadAll(r.Body)
		if err != nil {
			var tooLarge *http.MaxBytesError
			if errors.As(err, &tooLarge) {
				apicore.WriteProblem(w, r, http.StatusRequestEntityTooLarge, "Content Too Large", "request body exceeds the allowed size")
				return
			}
			apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "request does not match the API contract")
			return
		}
		r.Body = io.NopCloser(bytes.NewReader(body))
		if !json.Valid(body) {
			apicore.WriteProblem(w, r, http.StatusBadRequest, "Bad Request", "request does not match the API contract")
			return
		}
		next.ServeHTTP(w, r)
	})
}

func requireJSONContentType(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Method == http.MethodPost || r.Method == http.MethodPatch || r.Method == http.MethodPut {
			mediaType, _, err := mime.ParseMediaType(r.Header.Get("Content-Type"))
			if err != nil || mediaType != "application/json" {
				apicore.WriteProblem(w, r, http.StatusUnsupportedMediaType, "Unsupported Media Type", "request body must use application/json")
				return
			}
		}
		next.ServeHTTP(w, r)
	})
}

func (s *Server) GetPublicConfig(w http.ResponseWriter, _ *http.Request) {
	passwordMinimum := s.Config.PasswordMinimum
	if passwordMinimum == 0 {
		passwordMinimum = 12
	}
	pageSizeMaximum := s.Config.PageSizeMaximum
	if pageSizeMaximum == 0 {
		pageSizeMaximum = 100
	}
	response := generated.PublicConfig{
		ProductName:             "Workouts Explorer",
		PollingIntervalSeconds:  s.Config.PollingIntervalSeconds,
		MapFitPaddingPixels:     s.Config.MapFitPaddingPixels,
		PasswordMinimumLength:   passwordMinimum,
		PageSizeMaximum:         pageSizeMaximum,
		DefaultTableRowsPerPage: generated.PublicConfigDefaultTableRowsPerPage(s.Config.UserSettings().DefaultPreferences.TableRowsPerPage),
		BaseMaps:                publicBaseMaps(s.Config.BaseMaps),
		Features:                generated.PublicFeatures{CoverageMatcherDiagnostics: s.Config.CoverageDiagnostics.Enabled, FileUploads: s.Config.ScratchStorageEnabled},
	}
	apicore.WriteJSON(w, http.StatusOK, response)
}

func publicBaseMaps(value config.BaseMaps) generated.BaseMapsConfig {
	if len(value.StyleFamilies) == 0 {
		value = config.DefaultBaseMaps()
	}
	result := generated.BaseMapsConfig{FallbackFamilyId: value.FallbackFamilyID, Families: make([]generated.BaseMapFamily, 0, len(value.StyleFamilies)), WorkoutTypeMappings: make([]generated.BaseMapWorkoutTypeMapping, 0, len(value.WorkoutTypeMappings))}
	for _, family := range value.StyleFamilies {
		item := generated.BaseMapFamily{
			Id: family.ID, Label: family.Label, ResourceOrigins: family.ResourceOrigins,
			Styles:      generated.BaseMapStyles{Light: family.Styles.Light, Dark: family.Styles.Dark},
			Attribution: generated.BaseMapAttribution{Text: family.Attribution.Text, Links: make([]generated.BaseMapAttributionLink, 0, len(family.Attribution.Links))},
		}
		for _, link := range family.Attribution.Links {
			item.Attribution.Links = append(item.Attribution.Links, generated.BaseMapAttributionLink{Label: link.Label, Url: link.URL})
		}
		result.Families = append(result.Families, item)
	}
	for _, mapping := range value.WorkoutTypeMappings {
		result.WorkoutTypeMappings = append(result.WorkoutTypeMappings, generated.BaseMapWorkoutTypeMapping{
			ProviderLabel: mapping.ProviderLabel, NormalizedTypeKey: mapping.NormalizedTypeKey, FamilyId: mapping.FamilyID,
		})
	}
	return result
}

func (*Server) GetOpenAPIDocument(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Content-Type", "application/yaml")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(openAPIDocument)
}

func (s *Server) GetSwaggerUI(w http.ResponseWriter, r *http.Request) {
	s.Swagger.ServeHTTP(w, r)
}

func (*Server) GetLiveness(w http.ResponseWriter, _ *http.Request) {
	apicore.WriteJSON(w, http.StatusOK, generated.Health{Status: generated.Ok})
}

func (s *Server) GetReadiness(w http.ResponseWriter, r *http.Request) {
	ctx, cancel := context.WithTimeout(r.Context(), 2*time.Second)
	defer cancel()
	if !database.Ready(ctx, s.DB) {
		apicore.WriteProblem(w, r, http.StatusServiceUnavailable, "Service Unavailable", "database schema is unavailable or incompatible")
		return
	}
	apicore.WriteJSON(w, http.StatusOK, generated.Health{Status: generated.Ok})
}

func requestBodyLimit(limit int64) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			if r.ContentLength > limit {
				apicore.WriteProblem(w, r, http.StatusRequestEntityTooLarge, "Content Too Large", "request body exceeds the allowed size")
				return
			}
			r.Body = http.MaxBytesReader(w, r.Body, limit)
			next.ServeHTTP(w, r)
		})
	}
}

func securityHeaders(csp string) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			w.Header().Set("Content-Security-Policy", csp)
			w.Header().Set("X-Content-Type-Options", "nosniff")
			w.Header().Set("Referrer-Policy", "no-referrer")
			next.ServeHTTP(w, r)
		})
	}
}

func swaggerContentSecurityPolicy(swagger http.Handler) (string, error) {
	response := httptest.NewRecorder()
	swagger.ServeHTTP(response, httptest.NewRequest(http.MethodGet, "/swagger", nil))
	if response.Code != http.StatusOK {
		return "", fmt.Errorf("render embedded Swagger UI for CSP: status %d", response.Code)
	}
	scriptHashes := apicore.InlineHashes(response.Body.Bytes(), regexp.MustCompile(`(?s)<script>(.*?)</script>`))
	styleHashes := apicore.InlineHashes(response.Body.Bytes(), regexp.MustCompile(`(?s)<style>(.*?)</style>`))
	if len(scriptHashes) == 0 || len(styleHashes) == 0 {
		return "", fmt.Errorf("render embedded Swagger UI for CSP: inline assets not found")
	}
	return "default-src 'none'; script-src 'self' " + strings.Join(scriptHashes, " ") +
		"; style-src 'self' " + strings.Join(styleHashes, " ") +
		"; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'", nil
}
