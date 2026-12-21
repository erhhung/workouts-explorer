package config

import (
	"encoding/base64"
	"encoding/json"
	"fmt"
	"io"
	"math"
	"net"
	"net/mail"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"github.com/erhhung/workouts-explorer/internal/sourceconfig"
)

const (
	MaxRequestBodyBytes int64 = 1 << 20
	minPollingSeconds         = 1
	maxPollingSeconds         = 3600
	maxMapPaddingPixels       = 512
)

type Common struct {
	DatabaseURL       string
	ListenAddress     string
	OTLPEndpoint      string
	SourceKeyringFile string
	LocalSourceRoots  []string
}

type API struct {
	Common
	PublicURL                string
	BrowserSigninOrigins     []string
	PollingIntervalSeconds   int
	MapFitPaddingPixels      int
	BaseMaps                 BaseMaps
	TileServerURL            string
	MapTiles                 MapTiles
	SessionLifetime          time.Duration
	PasswordMinimum          int
	AllowAdminPassword       bool
	ScratchStorageEnabled    bool
	ScratchStorageRoot       string
	PageSizeMaximum          int
	HelmConfigurationFile    string
	Users                    *Users
	TaskHistory              *TaskHistory
	FileUpload               *FileUpload
	RateLimitKey             []byte
	TrustedProxyCIDRs        []*net.IPNet
	LocalDevelopment         bool
	SMTP                     SMTP
	CoverageDiagnostics      CoverageDiagnostics
	OSMProviders             []string
	OSMCatalogEnabled        bool
	OSMUpdatesEnabled        bool
	OSMStorageMetricsEnabled bool
	OSMPrometheusURL         string
	OSMStorageSelectorLabels map[string]string
	OSMStorageDatabases      []string
}

type CoverageDiagnostics struct {
	Enabled                        bool
	OSMDatabaseURL                 string
	UseReadReplicasOnly            bool
	Timeout                        time.Duration
	Concurrency                    int
	MinimumTraversalMeters         float64
	MotorLaneWidthMeters           float64
	BicycleLaneWidthMeters         float64
	ParkingLaneWidthMeters         float64
	SidewalkSetbackMeters          float64
	DirectionalDriftMeters         float64
	DeadEndEndpointAllowanceMeters float64
}

type FileUpload struct {
	MaxRetriesPerFile int
	AbandonedTTL      time.Duration
}

const DefaultUploadAbandonedTTL = 30 * time.Minute

func (c API) FileUploadSettings() FileUpload {
	if c.FileUpload == nil {
		return FileUpload{MaxRetriesPerFile: 1, AbandonedTTL: DefaultUploadAbandonedTTL}
	}
	settings := *c.FileUpload
	if settings.AbandonedTTL == 0 {
		settings.AbandonedTTL = DefaultUploadAbandonedTTL
	}
	return settings
}

type Worker struct {
	Common
	OSMDatabaseURL             string
	FileConcurrency            int
	AccountConcurrency         int
	GlobalConcurrency          int
	StagingRoot                string
	AutoSyncInterval           time.Duration
	AutoSyncPollInterval       time.Duration
	AutoSyncStaleDays          int
	SchedulerLease             time.Duration
	CoverageMinTraversalMeters float64
	CoverageBatchSize          int
	AbandonedUploadTTL         time.Duration
	ScratchStorageEnabled      bool
	ScratchStorageRoot         string
	OSM                        OSM
}

type CoverageWorker struct {
	DatabaseURL                string
	OSMDatabaseURL             string
	UseReadReplicasOnly        bool
	ListenAddress              string
	OTLPEndpoint               string
	JobConcurrency             int
	AutoRetryCount             int
	PollInterval               time.Duration
	AdmissionInterval          time.Duration
	LeaseDuration              time.Duration
	HeartbeatInterval          time.Duration
	RouteTimeout               time.Duration
	ReconciliationPollInterval time.Duration
	ReconciliationScanInterval time.Duration
	ReconciliationPageSize     int
	MinimumTraversalMeters     float64
	OSMAutoAddRegions          bool
}

type OSM struct {
	AutoAddRegions       bool
	UseReadReplicasOnly  bool
	MaxAutoDownloadBytes int64
	DataProviders        []string
	CatalogDatabaseURL   string
	MetadataConcurrency  int
	CatalogEnabled       bool
}

type SMTP struct {
	Address            string
	Username           string
	PasswordFile       string
	FromAddress        string
	AllowInsecureLocal bool
}

func LoadAPI() (API, error) {
	c, err := loadCommon("API_DATABASE_URL", "API_LISTEN_ADDRESS", ":8080")
	if err != nil {
		return API{}, err
	}
	polling, err := integerRange("UI_POLLING_INTERVAL_SECONDS", 30, minPollingSeconds, maxPollingSeconds)
	if err != nil {
		return API{}, err
	}
	padding, err := integerRange("MAP_FIT_PADDING_PIXELS", 48, 0, maxMapPaddingPixels)
	if err != nil {
		return API{}, err
	}
	baseMaps, err := parseBaseMaps(os.Getenv("BASE_MAPS_JSON"))
	if err != nil {
		return API{}, err
	}
	passwordMinimum, err := integerRange("PASSWORD_MINIMUM_LENGTH", 12, 12, 64)
	if err != nil {
		return API{}, err
	}
	allowAdminPassword, err := boolean("ALLOW_ADMIN_PASSWORD", false)
	if err != nil {
		return API{}, err
	}
	pageMaximum, err := integerRange("PAGE_SIZE_MAXIMUM", 100, 25, 1000)
	if err != nil {
		return API{}, err
	}
	users, err := loadUsers(pageMaximum)
	if err != nil {
		return API{}, err
	}
	historyMaxVisible, err := integerRange("TASK_HISTORY_MAX_VISIBLE", 1000, 0, 1_000_000)
	if err != nil {
		return API{}, err
	}
	historyMaxAgeDays, err := integerRange("TASK_HISTORY_MAX_AGE_DAYS", 180, 0, 36500)
	if err != nil {
		return API{}, err
	}
	uploadMaxRetries, err := integerRange("FILE_UPLOAD_MAX_RETRIES_PER_FILE", 1, 0, 10)
	if err != nil {
		return API{}, err
	}
	uploadTTL, err := loadUploadAbandonedTTL()
	if err != nil {
		return API{}, err
	}
	rateKey, err := secretKey("RATE_LIMIT_KEY")
	if err != nil {
		return API{}, err
	}
	trustedProxies, err := cidrs("TRUSTED_PROXY_CIDRS")
	if err != nil {
		return API{}, err
	}
	allowInsecureSMTP, err := boolean("SMTP_ALLOW_INSECURE_LOCAL", false)
	if err != nil {
		return API{}, err
	}
	localDevelopment, err := boolean("LOCAL_DEVELOPMENT", false)
	if err != nil {
		return API{}, err
	}
	scratchEnabled, scratchRoot, err := loadScratchStorage()
	if err != nil {
		return API{}, err
	}
	diagnosticsEnabled, err := boolean("COVERAGE_DIAGNOSTICS_ENABLED", false)
	if err != nil {
		return API{}, err
	}
	useReadReplicasOnly, err := boolean("OSM_USE_READ_REPLICAS_ONLY", false)
	if err != nil {
		return API{}, err
	}
	diagnosticsTimeout, err := durationRange("COVERAGE_DIAGNOSTICS_TIMEOUT", 120*time.Second, 5*time.Second, 120*time.Second)
	if err != nil {
		return API{}, err
	}
	diagnosticsConcurrency, err := integerRange("COVERAGE_DIAGNOSTICS_CONCURRENCY", 1, 1, 4)
	if err != nil {
		return API{}, err
	}
	diagnosticsMinimum, err := float64Range("COVERAGE_MIN_TRAVERSAL_METERS", 5, 0.1, 100)
	if err != nil {
		return API{}, err
	}
	motorLaneWidth, err := float64Range("COVERAGE_MOTOR_LANE_WIDTH_METERS", 3, 2.5, 4)
	if err != nil {
		return API{}, err
	}
	bicycleLaneWidth, err := float64Range("COVERAGE_BICYCLE_LANE_WIDTH_METERS", 1.5, 1, 2.5)
	if err != nil {
		return API{}, err
	}
	parkingLaneWidth, err := float64Range("COVERAGE_PARKING_LANE_WIDTH_METERS", 2.1, 1.5, 3)
	if err != nil {
		return API{}, err
	}
	sidewalkSetback, err := float64Range("COVERAGE_SIDEWALK_SETBACK_METERS", 3, 1, 5)
	if err != nil {
		return API{}, err
	}
	directionalDrift, err := float64Range("COVERAGE_DIRECTIONAL_DRIFT_METERS", 7, 0, 10)
	if err != nil {
		return API{}, err
	}
	deadEndEndpointAllowance, err := float64Range("COVERAGE_DEAD_END_ENDPOINT_ALLOWANCE_METERS", 3, 0, 10)
	if err != nil {
		return API{}, err
	}
	diagnosticsOSMURL := os.Getenv("API_OSM_DATABASE_URL")
	if diagnosticsEnabled && diagnosticsOSMURL == "" {
		return API{}, fmt.Errorf("API_OSM_DATABASE_URL is required when COVERAGE_DIAGNOSTICS_ENABLED is true")
	}
	sessionLifetime, err := durationRange("SESSION_LIFETIME", 6*time.Hour, 5*time.Minute, 24*time.Hour)
	if err != nil {
		return API{}, err
	}
	publicURL := env("PUBLIC_URL", "http://localhost:5173")
	mapTiles, err := loadMapTiles()
	if err != nil {
		return API{}, err
	}
	browserSigninOrigins, err := loadBrowserSigninOrigins(publicURL, localDevelopment)
	if err != nil {
		return API{}, err
	}
	providers, err := identifierList("OSM_DATA_PROVIDERS_JSON", `["geofabrik"]`, false)
	if err != nil {
		return API{}, err
	}
	catalogEnabled, err := boolean("OSM_CATALOG_REFRESH_ENABLED", false)
	if err != nil {
		return API{}, err
	}
	var storageLabels map[string]string
	if err := json.Unmarshal([]byte(env("OSM_STORAGE_SELECTOR_LABELS_JSON", "{}")), &storageLabels); err != nil {
		return API{}, fmt.Errorf("invalid OSM storage selector labels")
	}
	storageDatabases, err := identifierList("OSM_STORAGE_DATABASE_NAMES_JSON", `["osm"]`, false)
	if err != nil {
		return API{}, err
	}
	result := API{
		OSMUpdatesEnabled:        env("OSM_REGION_UPDATES_ENABLED", "false") == "true",
		OSMStorageMetricsEnabled: env("OSM_STORAGE_METRICS_ENABLED", "false") == "true" && strings.TrimSpace(os.Getenv("OSM_PROMETHEUS_URL")) != "",
		OSMPrometheusURL:         strings.TrimSpace(os.Getenv("OSM_PROMETHEUS_URL")),
		OSMStorageSelectorLabels: storageLabels,
		OSMStorageDatabases:      storageDatabases,
		OSMCatalogEnabled:        catalogEnabled,
		OSMProviders:             providers,
		Common:                   c,
		PublicURL:                publicURL,
		BrowserSigninOrigins:     browserSigninOrigins,
		PollingIntervalSeconds:   polling,
		MapFitPaddingPixels:      padding,
		BaseMaps:                 baseMaps,
		TileServerURL:            env("TILE_SERVER_URL", "http://127.0.0.1:3000"),
		MapTiles:                 mapTiles,
		SessionLifetime:          sessionLifetime,
		PasswordMinimum:          passwordMinimum,
		AllowAdminPassword:       allowAdminPassword,
		ScratchStorageEnabled:    scratchEnabled,
		ScratchStorageRoot:       scratchRoot,
		FileUpload:               &FileUpload{MaxRetriesPerFile: uploadMaxRetries, AbandonedTTL: uploadTTL},
		PageSizeMaximum:          pageMaximum,
		HelmConfigurationFile:    os.Getenv("HELM_CONFIGURATION_FILE"),
		Users:                    users,
		TaskHistory:              &TaskHistory{MaxVisible: historyMaxVisible, MaxAgeDays: historyMaxAgeDays},
		RateLimitKey:             rateKey,
		TrustedProxyCIDRs:        trustedProxies,
		LocalDevelopment:         localDevelopment,
		SMTP: SMTP{
			Address:            os.Getenv("SMTP_ADDRESS"),
			Username:           os.Getenv("SMTP_USERNAME"),
			PasswordFile:       os.Getenv("SMTP_PASSWORD_FILE"),
			FromAddress:        os.Getenv("SMTP_FROM_ADDRESS"),
			AllowInsecureLocal: allowInsecureSMTP,
		},
		CoverageDiagnostics: CoverageDiagnostics{
			Enabled: diagnosticsEnabled, OSMDatabaseURL: diagnosticsOSMURL, Timeout: diagnosticsTimeout,
			UseReadReplicasOnly: useReadReplicasOnly,
			Concurrency:         diagnosticsConcurrency, MinimumTraversalMeters: diagnosticsMinimum,
			MotorLaneWidthMeters: motorLaneWidth, BicycleLaneWidthMeters: bicycleLaneWidth,
			ParkingLaneWidthMeters: parkingLaneWidth, SidewalkSetbackMeters: sidewalkSetback,
			DirectionalDriftMeters: directionalDrift, DeadEndEndpointAllowanceMeters: deadEndEndpointAllowance,
		},
	}
	if err := validatePublicOrigin(result.PublicURL, result.LocalDevelopment); err != nil {
		return API{}, err
	}
	if err := validateHTTPURL("TILE_SERVER_URL", result.TileServerURL, false); err != nil {
		return API{}, err
	}
	if err := validateSMTP(result.SMTP, result.LocalDevelopment); err != nil {
		return API{}, err
	}
	return result, nil
}

func secretKey(name string) ([]byte, error) {
	raw := os.Getenv(name)
	decoded, err := base64.RawStdEncoding.DecodeString(raw)
	if err != nil || len(decoded) < 32 {
		return nil, fmt.Errorf("%s must be unpadded base64 encoding at least 32 random bytes", name)
	}
	return decoded, nil
}

func cidrs(name string) ([]*net.IPNet, error) {
	if strings.TrimSpace(os.Getenv(name)) == "" {
		return nil, nil
	}
	parts := strings.Split(os.Getenv(name), ",")
	result := make([]*net.IPNet, 0, len(parts))
	for _, raw := range parts {
		_, network, err := net.ParseCIDR(strings.TrimSpace(raw))
		if err != nil {
			return nil, fmt.Errorf("%s must contain only CIDR prefixes", name)
		}
		result = append(result, network)
	}
	return result, nil
}

func validateSMTP(cfg SMTP, localDevelopment bool) error {
	host, port, err := net.SplitHostPort(cfg.Address)
	if err != nil || host == "" || port == "" {
		return fmt.Errorf("SMTP_ADDRESS must be a host and port")
	}
	if cfg.FromAddress == "" {
		return fmt.Errorf("SMTP_FROM_ADDRESS is required")
	}
	from, err := mail.ParseAddress(cfg.FromAddress)
	if err != nil || from.Address != cfg.FromAddress || !strings.Contains(cfg.FromAddress, "@") {
		return fmt.Errorf("SMTP_FROM_ADDRESS must be one addr-spec without a display name")
	}
	if cfg.AllowInsecureLocal {
		if !localDevelopment || port != "1025" || !isLoopbackHost(host) || cfg.Username != "" || cfg.PasswordFile != "" {
			return fmt.Errorf("SMTP_ALLOW_INSECURE_LOCAL requires LOCAL_DEVELOPMENT and a loopback host on port 1025 without credentials")
		}
		return nil
	}
	if cfg.Username == "" || cfg.PasswordFile == "" {
		return fmt.Errorf("SMTP_USERNAME and SMTP_PASSWORD_FILE are required")
	}
	return nil
}

func validatePublicOrigin(raw string, localDevelopment bool) error {
	parsed, err := url.Parse(raw)
	if err != nil || parsed.Hostname() == "" || parsed.User != nil || parsed.Path != "" || parsed.RawQuery != "" || parsed.Fragment != "" {
		return fmt.Errorf("PUBLIC_URL must be an origin without user information, path, query, or fragment")
	}
	if parsed.Scheme == "https" {
		return nil
	}
	if parsed.Scheme != "http" || !localDevelopment || !isLoopbackHost(parsed.Hostname()) {
		return fmt.Errorf("PUBLIC_URL must use https except for explicit loopback local development")
	}
	return nil
}

func loadBrowserSigninOrigins(publicURL string, localDevelopment bool) ([]string, error) {
	raw := strings.TrimSpace(os.Getenv("BROWSER_SIGNIN_ORIGINS"))
	if raw == "" {
		return []string{publicURL}, nil
	}
	parts := strings.Split(raw, ",")
	if len(parts) > 16 {
		return nil, fmt.Errorf("BROWSER_SIGNIN_ORIGINS must contain at most 16 origins")
	}
	result := make([]string, 0, len(parts))
	seen := make(map[string]struct{}, len(parts))
	includesPublicURL := false
	for _, part := range parts {
		origin := strings.TrimSpace(part)
		if origin == "" || validatePublicOrigin(origin, localDevelopment) != nil {
			return nil, fmt.Errorf("BROWSER_SIGNIN_ORIGINS must contain only valid public origins")
		}
		parsed, _ := url.Parse(origin)
		canonical := strings.ToLower(parsed.Scheme) + "://" + strings.ToLower(parsed.Host)
		if _, exists := seen[canonical]; exists {
			return nil, fmt.Errorf("BROWSER_SIGNIN_ORIGINS must not contain duplicate origins")
		}
		seen[canonical] = struct{}{}
		result = append(result, canonical)
		includesPublicURL = includesPublicURL || strings.EqualFold(canonical, publicURL)
	}
	if !includesPublicURL {
		return nil, fmt.Errorf("BROWSER_SIGNIN_ORIGINS must include PUBLIC_URL")
	}
	return result, nil
}

func loadScratchStorage() (bool, string, error) {
	enabled, err := boolean("SCRATCH_STORAGE_ENABLED", false)
	if err != nil {
		return false, "", err
	}
	root := env("SCRATCH_STORAGE_ROOT", "/scratch")
	if enabled && (!filepath.IsAbs(root) || filepath.Clean(root) != root || root == "/") {
		return false, "", fmt.Errorf("invalid SCRATCH_STORAGE_ROOT")
	}
	return enabled, root, nil
}

func loadUploadAbandonedTTL() (time.Duration, error) {
	return durationRange("FILE_UPLOAD_ABANDONED_TTL", DefaultUploadAbandonedTTL, time.Second, time.Duration(1<<63-1))
}

func LoadWorker() (Worker, error) {
	scratchEnabled, scratchRoot, err := loadScratchStorage()
	if err != nil {
		return Worker{}, err
	}
	common, err := loadCommon("WORKER_DATABASE_URL", "WORKER_LISTEN_ADDRESS", ":8081")
	if err != nil {
		return Worker{}, err
	}
	abandonedTTL, err := loadUploadAbandonedTTL()
	if err != nil {
		return Worker{}, err
	}
	osmDatabaseURL := os.Getenv("OSM_DATABASE_URL")
	if osmDatabaseURL == "" {
		return Worker{}, fmt.Errorf("OSM_DATABASE_URL is required")
	}
	fileConcurrency, err := integerRange("WORKER_FILE_CONCURRENCY", 2, 1, 16)
	if err != nil {
		return Worker{}, err
	}
	accountConcurrency, err := integerRange("ACCOUNT_FILE_CONCURRENCY", 2, 1, 16)
	if err != nil {
		return Worker{}, err
	}
	globalConcurrency, err := integerRange("GLOBAL_FILE_CONCURRENCY", 4, 1, 16)
	if err != nil {
		return Worker{}, err
	}
	if accountConcurrency > globalConcurrency {
		return Worker{}, fmt.Errorf("ACCOUNT_FILE_CONCURRENCY must not exceed GLOBAL_FILE_CONCURRENCY")
	}
	autoSyncInterval, err := durationRange("AUTO_SYNC_INTERVAL", 24*time.Hour, 5*time.Minute, 168*time.Hour)
	if err != nil {
		return Worker{}, err
	}
	autoSyncPollInterval, err := durationRange("AUTO_SYNC_POLL_INTERVAL", 30*time.Second, time.Second, 5*time.Minute)
	if err != nil {
		return Worker{}, err
	}
	autoSyncStaleDays, err := integerRange("AUTO_SYNC_STALE_DAYS", 3, 1, 30)
	if err != nil {
		return Worker{}, err
	}
	schedulerLease, err := durationRange("SCHEDULER_LEASE_DURATION", 2*time.Minute, time.Second, 15*time.Minute)
	if err != nil {
		return Worker{}, err
	}
	if schedulerLease <= autoSyncPollInterval {
		return Worker{}, fmt.Errorf("SCHEDULER_LEASE_DURATION must exceed AUTO_SYNC_POLL_INTERVAL")
	}
	coverageMinimum, err := float64Range("COVERAGE_MIN_TRAVERSAL_METERS", 5, 0.1, 100)
	if err != nil {
		return Worker{}, err
	}
	coverageBatchSize, err := integerRange("WORKER_COVERAGE_BATCH_SIZE", 25, 1, 1000)
	if err != nil {
		return Worker{}, err
	}
	osm, err := LoadOSM()
	if err != nil {
		return Worker{}, err
	}
	stagingRoot := env("WORKER_STAGING_ROOT", "/var/lib/workouts/staging")
	if !filepath.IsAbs(stagingRoot) || filepath.Clean(stagingRoot) != stagingRoot || stagingRoot == string(filepath.Separator) {
		return Worker{}, fmt.Errorf("WORKER_STAGING_ROOT must be a clean absolute path other than the filesystem root")
	}
	return Worker{
		Common: common, OSMDatabaseURL: osmDatabaseURL, FileConcurrency: fileConcurrency, AccountConcurrency: accountConcurrency,
		GlobalConcurrency: globalConcurrency, StagingRoot: stagingRoot, AutoSyncInterval: autoSyncInterval,
		AutoSyncPollInterval: autoSyncPollInterval, AutoSyncStaleDays: autoSyncStaleDays, SchedulerLease: schedulerLease,
		CoverageMinTraversalMeters: coverageMinimum,
		CoverageBatchSize:          coverageBatchSize,
		AbandonedUploadTTL:         abandonedTTL,
		ScratchStorageEnabled:      scratchEnabled,
		ScratchStorageRoot:         scratchRoot,
		OSM:                        osm,
	}, nil
}

func LoadCoverageWorker() (CoverageWorker, error) {
	databaseURL := os.Getenv("COVERAGE_WORKER_DATABASE_URL")
	if databaseURL == "" {
		return CoverageWorker{}, fmt.Errorf("COVERAGE_WORKER_DATABASE_URL is required")
	}
	osmDatabaseURL := os.Getenv("COVERAGE_WORKER_OSM_DATABASE_URL")
	if osmDatabaseURL == "" {
		return CoverageWorker{}, fmt.Errorf("COVERAGE_WORKER_OSM_DATABASE_URL is required")
	}
	jobConcurrency, err := integerRange("COVERAGE_WORKER_JOB_CONCURRENCY", 2, 1, 8)
	if err != nil {
		return CoverageWorker{}, err
	}
	autoRetryCount, err := integerRange("COVERAGE_WORKER_AUTO_RETRY_COUNT", 1, 0, 20)
	if err != nil {
		return CoverageWorker{}, err
	}
	poll, err := durationRange("COVERAGE_WORKER_POLL_INTERVAL", time.Second, 100*time.Millisecond, time.Minute)
	if err != nil {
		return CoverageWorker{}, err
	}
	admission, err := durationRange("COVERAGE_WORKER_ADMISSION_INTERVAL", time.Second, 100*time.Millisecond, time.Minute)
	if err != nil {
		return CoverageWorker{}, err
	}
	lease, err := durationRange("COVERAGE_WORKER_LEASE_DURATION", 7*time.Minute, 30*time.Second, 15*time.Minute)
	if err != nil {
		return CoverageWorker{}, err
	}
	heartbeat, err := durationRange("COVERAGE_WORKER_HEARTBEAT_INTERVAL", 20*time.Second, time.Second, 5*time.Minute)
	if err != nil {
		return CoverageWorker{}, err
	}
	routeTimeout, err := durationRange("COVERAGE_WORKER_ROUTE_TIMEOUT", 6*time.Minute, 5*time.Second, 10*time.Minute)
	if err != nil {
		return CoverageWorker{}, err
	}
	if heartbeat >= lease/2 {
		return CoverageWorker{}, fmt.Errorf("COVERAGE_WORKER_HEARTBEAT_INTERVAL must be less than half COVERAGE_WORKER_LEASE_DURATION")
	}
	if routeTimeout+10*time.Second >= lease {
		return CoverageWorker{}, fmt.Errorf("COVERAGE_WORKER_ROUTE_TIMEOUT plus cleanup margin must be less than COVERAGE_WORKER_LEASE_DURATION")
	}
	reconciliationPoll, err := durationRange("COVERAGE_RECONCILIATION_POLL_INTERVAL", 30*time.Second, time.Second, 5*time.Minute)
	if err != nil {
		return CoverageWorker{}, err
	}
	reconciliationScan, err := durationRange("COVERAGE_RECONCILIATION_SCAN_INTERVAL", 24*time.Hour, time.Hour, 30*24*time.Hour)
	if err != nil {
		return CoverageWorker{}, err
	}
	reconciliationPageSize, err := integerRange("COVERAGE_RECONCILIATION_PAGE_SIZE", 10, 1, 100)
	if err != nil {
		return CoverageWorker{}, err
	}
	minimumTraversal, err := float64Range("COVERAGE_MIN_TRAVERSAL_METERS", 5, 0.1, 100)
	if err != nil {
		return CoverageWorker{}, err
	}
	osmAutoAddRegions, err := boolean("OSM_AUTO_ADD_REGIONS", false)
	if err != nil {
		return CoverageWorker{}, err
	}
	useReadReplicasOnly, err := boolean("OSM_USE_READ_REPLICAS_ONLY", false)
	if err != nil {
		return CoverageWorker{}, err
	}
	if useReadReplicasOnly && osmAutoAddRegions {
		return CoverageWorker{}, fmt.Errorf("OSM_USE_READ_REPLICAS_ONLY must not be enabled with OSM_AUTO_ADD_REGIONS")
	}
	return CoverageWorker{DatabaseURL: databaseURL, OSMDatabaseURL: osmDatabaseURL,
		JobConcurrency: jobConcurrency, AutoRetryCount: autoRetryCount,
		ListenAddress: env("COVERAGE_WORKER_LISTEN_ADDRESS", ":8082"), OTLPEndpoint: otlpEndpoint(),
		PollInterval: poll, AdmissionInterval: admission, LeaseDuration: lease,
		HeartbeatInterval: heartbeat, RouteTimeout: routeTimeout,
		ReconciliationPollInterval: reconciliationPoll, ReconciliationScanInterval: reconciliationScan,
		ReconciliationPageSize: reconciliationPageSize, MinimumTraversalMeters: minimumTraversal,
		OSMAutoAddRegions: osmAutoAddRegions, UseReadReplicasOnly: useReadReplicasOnly}, nil
}

func LoadOSM() (OSM, error) {
	autoAdd, err := boolean("OSM_AUTO_ADD_REGIONS", false)
	if err != nil {
		return OSM{}, err
	}
	useReadReplicasOnly, err := boolean("OSM_USE_READ_REPLICAS_ONLY", false)
	if err != nil {
		return OSM{}, err
	}
	if useReadReplicasOnly && autoAdd {
		return OSM{}, fmt.Errorf("OSM_USE_READ_REPLICAS_ONLY must not be enabled with OSM_AUTO_ADD_REGIONS")
	}
	maximum, err := int64Range("OSM_MAX_AUTO_DOWNLOAD_BYTES", 1<<30, 1, 1<<40)
	if err != nil {
		return OSM{}, err
	}
	providers, err := identifierList("OSM_DATA_PROVIDERS_JSON", `["geofabrik"]`, false)
	if err != nil {
		return OSM{}, err
	}
	if autoAdd && len(providers) == 0 {
		return OSM{}, fmt.Errorf("OSM_DATA_PROVIDERS_JSON must not be empty when OSM_AUTO_ADD_REGIONS is enabled")
	}
	concurrency, err := integerRange("OSM_CATALOG_METADATA_CONCURRENCY", 5, 1, 32)
	if err != nil {
		return OSM{}, err
	}
	enabled, err := boolean("OSM_CATALOG_REFRESH_ENABLED", false)
	if err != nil {
		return OSM{}, err
	}
	catalogURL := os.Getenv("OSM_CATALOG_DATABASE_URL")
	if enabled && catalogURL == "" {
		return OSM{}, fmt.Errorf("OSM_CATALOG_DATABASE_URL is required for catalog refresh")
	}
	return OSM{AutoAddRegions: autoAdd, UseReadReplicasOnly: useReadReplicasOnly, MaxAutoDownloadBytes: maximum, DataProviders: providers,
		CatalogDatabaseURL: catalogURL, MetadataConcurrency: concurrency, CatalogEnabled: enabled}, nil
}

func identifierList(name, fallback string, qualified bool) ([]string, error) {
	raw := os.Getenv(name)
	if strings.TrimSpace(raw) == "" {
		raw = fallback
	}
	var values []string
	decoder := json.NewDecoder(strings.NewReader(raw))
	if err := decoder.Decode(&values); err != nil || decoder.Decode(&struct{}{}) != io.EOF {
		return nil, fmt.Errorf("%s must be one JSON string array", name)
	}
	seen := make(map[string]struct{}, len(values))
	for _, value := range values {
		parts := strings.Split(value, ":")
		if (!qualified && len(parts) != 1) || (qualified && len(parts) != 2) {
			return nil, fmt.Errorf("%s contains an invalid identifier", name)
		}
		for index, part := range parts {
			pieces := []string{part}
			if qualified && index == 1 {
				if len(part) > 192 {
					return nil, fmt.Errorf("%s contains an invalid identifier", name)
				}
				pieces = strings.Split(part, "/")
			}
			for _, piece := range pieces {
				if !validIdentifier(piece) {
					return nil, fmt.Errorf("%s contains an invalid identifier", name)
				}
			}
		}
		if _, exists := seen[value]; exists {
			return nil, fmt.Errorf("%s must not contain duplicates", name)
		}
		seen[value] = struct{}{}
	}
	return values, nil
}

func validIdentifier(value string) bool {
	if len(value) == 0 || len(value) > 64 || value[0] < 'a' || value[0] > 'z' {
		return false
	}
	for _, character := range value[1:] {
		if (character < 'a' || character > 'z') && (character < '0' || character > '9') && character != '-' {
			return false
		}
	}
	return true
}

func loadCommon(databaseVariable, listenVariable, defaultListen string) (Common, error) {
	databaseURL := os.Getenv(databaseVariable)
	if databaseURL == "" {
		return Common{}, fmt.Errorf("%s is required", databaseVariable)
	}
	keyringFile := os.Getenv("SOURCE_KEYRING_FILE")
	if keyringFile == "" || !filepath.IsAbs(keyringFile) {
		return Common{}, fmt.Errorf("SOURCE_KEYRING_FILE must be an absolute path")
	}
	roots, err := sourceconfig.ParseRoots(os.Getenv("LOCAL_SOURCE_ROOTS"))
	if err != nil {
		return Common{}, err
	}
	return Common{
		DatabaseURL:       databaseURL,
		ListenAddress:     env(listenVariable, defaultListen),
		OTLPEndpoint:      otlpEndpoint(),
		SourceKeyringFile: keyringFile,
		LocalSourceRoots:  roots,
	}, nil
}

func ShutdownTimeout() time.Duration { return 10 * time.Second }

func ReadHeaderTimeout() time.Duration { return 5 * time.Second }
func ReadTimeout() time.Duration       { return 15 * time.Second }
func WriteTimeout() time.Duration      { return 30 * time.Second }
func IdleTimeout() time.Duration       { return 60 * time.Second }

func otlpEndpoint() string {
	return os.Getenv("OTEL_EXPORTER_OTLP_ENDPOINT")
}

func env(name, fallback string) string {
	if value := os.Getenv(name); value != "" {
		return value
	}
	return fallback
}

func integerRange(name string, fallback, minimum, maximum int) (int, error) {
	raw := os.Getenv(name)
	if raw == "" {
		return fallback, nil
	}
	value, err := strconv.Atoi(raw)
	if err != nil || value < minimum || value > maximum {
		return 0, fmt.Errorf("%s must be an integer between %d and %d", name, minimum, maximum)
	}
	return value, nil
}

func int64Range(name string, fallback, minimum, maximum int64) (int64, error) {
	raw := os.Getenv(name)
	if raw == "" {
		return fallback, nil
	}
	value, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || value < minimum || value > maximum {
		return 0, fmt.Errorf("%s must be an integer from %d through %d", name, minimum, maximum)
	}
	return value, nil
}

func float64Range(name string, fallback, minimum, maximum float64) (float64, error) {
	raw := os.Getenv(name)
	if raw == "" {
		return fallback, nil
	}
	value, err := strconv.ParseFloat(raw, 64)
	if err != nil || math.IsNaN(value) || math.IsInf(value, 0) || value < minimum || value > maximum {
		return 0, fmt.Errorf("%s must be a number between %g and %g", name, minimum, maximum)
	}
	return value, nil
}

func durationRange(name string, fallback, minimum, maximum time.Duration) (time.Duration, error) {
	raw := os.Getenv(name)
	if raw == "" {
		return fallback, nil
	}
	value, err := time.ParseDuration(raw)
	if err != nil || value < minimum || value > maximum {
		return 0, fmt.Errorf("%s must be a duration between %s and %s", name, minimum, maximum)
	}
	return value, nil
}

func boolean(name string, fallback bool) (bool, error) {
	raw := os.Getenv(name)
	if raw == "" {
		return fallback, nil
	}
	value, err := strconv.ParseBool(raw)
	if err != nil {
		return false, fmt.Errorf("%s must be a boolean", name)
	}
	return value, nil
}

func validateHTTPURL(name, raw string, allowFragment bool) error {
	parsed, err := url.Parse(raw)
	if err != nil || (parsed.Scheme != "http" && parsed.Scheme != "https") || parsed.Hostname() == "" || parsed.User != nil {
		return fmt.Errorf("%s must be an http or https URL without user information", name)
	}
	if !allowFragment && parsed.Fragment != "" {
		return fmt.Errorf("%s must not contain a fragment", name)
	}
	if parsed.RawQuery != "" {
		return fmt.Errorf("%s must not contain a query", name)
	}
	return nil
}

func isLoopbackHost(host string) bool {
	host = strings.ToLower(strings.TrimSuffix(host, "."))
	if host == "localhost" || strings.HasSuffix(host, ".localhost") {
		return true
	}
	ip := net.ParseIP(host)
	return ip != nil && ip.IsLoopback()
}
