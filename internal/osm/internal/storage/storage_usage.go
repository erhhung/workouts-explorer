package storage

import (
	"context"
	"errors"
	"math"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type StorageUsageNode struct {
	Pod                    string     `json:"pod"`
	Namespace              string     `json:"namespace"`
	Role                   string     `json:"role"`
	PVCs                   []string   `json:"pvcs"`
	CapacityBytes          *int64     `json:"capacityBytes"`
	RequestedCapacityBytes *int64     `json:"requestedCapacityBytes"`
	AvailableBytes         *int64     `json:"availableBytes"`
	UsedBytes              *int64     `json:"usedBytes"`
	ApplicationBytes       *int64     `json:"applicationBytes"`
	SampledAt              *time.Time `json:"sampledAt"`
	Issue                  string     `json:"issue,omitempty"`
	VolumeIssue            string     `json:"volumeIssue,omitempty"`
}
type StorageUsage struct {
	Configured bool               `json:"configured"`
	CheckedAt  time.Time          `json:"checkedAt"`
	Databases  []string           `json:"databases"`
	Nodes      []StorageUsageNode `json:"nodes"`
	Issue      string             `json:"issue,omitempty"`
}

// StorageUsageReader observes the cluster anchored by a configured PostgreSQL PVC.
// It does not apply processing admission policy or require a database connection.
type StorageUsageReader struct {
	PrometheusURL  string
	SelectorLabels map[string]string
	Databases      []string
	HTTPClient     *http.Client
	Now            func() time.Time
	mu             sync.Mutex
	cached         *StorageUsage
}

func (r *StorageUsageReader) Configured() bool {
	return r != nil && r.PrometheusURL != "" && r.SelectorLabels["namespace"] != "" && r.SelectorLabels["persistentvolumeclaim"] != "" && len(r.Databases) > 0
}

func metricSelector(labels map[string]string) string {
	keys := make([]string, 0, len(labels))
	for key := range labels {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	parts := make([]string, 0, len(keys))
	for _, key := range keys {
		parts = append(parts, key+"="+strconv.Quote(labels[key]))
	}
	return "{" + strings.Join(parts, ",") + "}"
}
func regexSelector(labels map[string]string, key string, values []string) string {
	return appendRegexSelector(metricSelector(labels), key, values)
}

func appendRegexSelector(selector, key string, values []string) string {
	parts := make([]string, 0, len(values))
	for _, value := range values {
		parts = append(parts, regexp.QuoteMeta(value))
	}
	return strings.TrimSuffix(selector, "}") + "," + key + "=~" + strconv.Quote(strings.Join(parts, "|")) + "}"
}

func (r *StorageUsageReader) Read(ctx context.Context) (StorageUsage, error) {
	now := time.Now().UTC()
	if r.Now != nil {
		now = r.Now().UTC()
	}
	empty := StorageUsage{Configured: r.Configured(), CheckedAt: now, Databases: r.Databases, Nodes: []StorageUsageNode{}}
	if !empty.Configured {
		return empty, nil
	}
	r.mu.Lock()
	defer r.mu.Unlock()
	if err := ctx.Err(); err != nil {
		return empty, err
	}
	if r.cached != nil && now.Sub(r.cached.CheckedAt) >= 0 && now.Sub(r.cached.CheckedAt) < 15*time.Second {
		return *r.cached, nil
	}
	value, err := r.read(ctx, now)
	if err != nil {
		return empty, err
	}
	r.cached = &value
	return value, nil
}

func (r *StorageUsageReader) read(ctx context.Context, now time.Time) (StorageUsage, error) {
	result := StorageUsage{Configured: true, CheckedAt: now, Databases: append([]string(nil), r.Databases...), Nodes: []StorageUsageNode{}}
	base, err := url.Parse(r.PrometheusURL)
	if err != nil || base.Host == "" || (base.Scheme != "http" && base.Scheme != "https") || base.User != nil || base.Fragment != "" || len(r.Databases) > 16 {
		return result, errors.New("invalid storage metrics configuration")
	}
	client := r.HTTPClient
	if client == nil {
		client = &http.Client{Timeout: 5 * time.Second}
	}
	p := PrometheusStoragePreflight{HTTPClient: client, MaximumAge: DefaultMaximumAge, RetryDelays: []time.Duration{}}
	get := func(metric, selector string) ([]prometheusSample, error) {
		query := metric + selector
		samples, err := p.query(ctx, base, query, now)
		if err != nil {
			return nil, err
		}
		timestamps, err := p.query(ctx, base, "timestamp("+query+")", now)
		if err != nil {
			return nil, err
		}
		if len(samples) > 1024 || len(timestamps) > 1024 {
			return nil, errors.New("too many storage metric samples")
		}
		// Unlike processing admission, observation isolates bad series to their node.
		sourceTimes := map[string][]time.Time{}
		for _, sample := range timestamps {
			identity := metricIdentity(sample.Metric)
			var timestamp time.Time
			if sample.Value >= 0 && sample.Value < float64(math.MaxInt64/int64(time.Second)) {
				timestamp = time.Unix(0, int64(sample.Value*float64(time.Second))).UTC()
			}
			sourceTimes[identity] = append(sourceTimes[identity], timestamp)
		}
		for i := range samples {
			if samples[i].Metric["__name__"] != metric {
				return nil, errors.New("unexpected storage metric")
			}
			samples[i].Timestamp = time.Time{}
			if times := sourceTimes[metricIdentity(samples[i].Metric)]; len(times) == 1 {
				samples[i].Timestamp = times[0]
			}
		}
		return samples, nil
	}
	valid := func(sample prometheusSample) bool {
		return sample.Value < float64(math.MaxInt64) && p.validateSample(sample, now) == nil
	}
	namespace := r.SelectorLabels["namespace"]
	anchors, err := get("kube_pod_spec_volumes_persistentvolumeclaims_info", metricSelector(map[string]string{"namespace": namespace, "persistentvolumeclaim": r.SelectorLabels["persistentvolumeclaim"]}))
	if err != nil {
		return result, err
	}
	anchorPod := ""
	for _, sample := range anchors {
		if !valid(sample) || sample.Value != 1 || sample.Metric["namespace"] != namespace || sample.Metric["persistentvolumeclaim"] != r.SelectorLabels["persistentvolumeclaim"] || sample.Metric["pod"] == "" {
			return result, errors.New("invalid anchor PVC mapping")
		}
		if anchorPod != "" && anchorPod != sample.Metric["pod"] {
			return result, errors.New("ambiguous anchor PVC mapping")
		}
		anchorPod = sample.Metric["pod"]
	}
	if anchorPod == "" {
		return result, errors.New("PostgreSQL PVC mapping unavailable")
	}
	// Kubernetes ownership identifies members even when the anchor's exporter is down.
	owners, err := get("kube_pod_owner", metricSelector(map[string]string{"namespace": namespace, "pod": anchorPod, "owner_is_controller": "true"}))
	if err != nil {
		return result, err
	}
	if len(owners) != 1 || !valid(owners[0]) || owners[0].Value != 1 || owners[0].Metric["namespace"] != namespace || owners[0].Metric["pod"] != anchorPod || owners[0].Metric["owner_is_controller"] != "true" || owners[0].Metric["owner_name"] == "" || owners[0].Metric["owner_kind"] == "" {
		return result, errors.New("PostgreSQL controller mapping unavailable or ambiguous")
	}
	owner := owners[0].Metric
	members, err := get("kube_pod_owner", metricSelector(map[string]string{"namespace": namespace, "owner_name": owner["owner_name"], "owner_kind": owner["owner_kind"], "owner_is_controller": "true"}))
	if err != nil {
		return result, err
	}
	nodes := map[string]*StorageUsageNode{}
	pods := []string{}
	for _, sample := range members {
		pod := sample.Metric["pod"]
		if !valid(sample) || sample.Value != 1 || pod == "" || sample.Metric["namespace"] != namespace || sample.Metric["owner_name"] != owner["owner_name"] || sample.Metric["owner_kind"] != owner["owner_kind"] || sample.Metric["owner_is_controller"] != "true" || nodes[pod] != nil {
			return result, errors.New("invalid or ambiguous PostgreSQL membership")
		}
		nodes[pod] = &StorageUsageNode{Pod: pod, Namespace: namespace, Role: "unknown", PVCs: []string{}}
		pods = append(pods, pod)
	}
	if len(nodes) == 0 || len(nodes) > 32 || nodes[anchorPod] == nil {
		return result, errors.New("PostgreSQL membership unavailable or too large")
	}
	scope := regexSelector(map[string]string{"namespace": namespace}, "pod", pods)
	roles, roleErr := get("pg_replication_is_replica", scope)
	roleSamples := map[string][]prometheusSample{}
	if roleErr == nil {
		for _, sample := range roles {
			if nodes[sample.Metric["pod"]] != nil {
				roleSamples[sample.Metric["pod"]] = append(roleSamples[sample.Metric["pod"]], sample)
			}
		}
	}
	primary := 0
	for pod, samples := range roleSamples {
		if len(samples) != 1 || !valid(samples[0]) || samples[0].Metric["namespace"] != namespace || samples[0].Metric["service"] == "" || (samples[0].Value != 0 && samples[0].Value != 1) {
			continue
		}
		nodes[pod].Role = "replica"
		if samples[0].Value == 0 {
			nodes[pod].Role = "primary"
			primary++
		}
	}
	if primary != 1 {
		result.Issue = "The PostgreSQL primary role is unavailable or ambiguous. Available storage measurements are shown independently."
		for _, node := range nodes {
			if node.Role == "primary" {
				node.Role = "unknown"
			}
		}
	}
	mappings, err := get("kube_pod_spec_volumes_persistentvolumeclaims_info", regexSelector(map[string]string{"namespace": namespace}, "pod", pods))
	pvcOwner := map[string]string{}
	if err != nil {
		mappings = nil
	}
	ambiguousPVCs := map[string]bool{}
	invalidMappings := map[string]bool{}
	for _, sample := range mappings {
		pod, pvc := sample.Metric["pod"], sample.Metric["persistentvolumeclaim"]
		node := nodes[pod]
		if node == nil {
			continue
		}
		if !valid(sample) || pvc == "" || sample.Value != 1 || sample.Metric["namespace"] != namespace {
			invalidMappings[pod] = true
			continue
		}
		if owner, exists := pvcOwner[pvc]; exists {
			if owner != pod {
				ambiguousPVCs[pvc] = true
				invalidMappings[pod], invalidMappings[owner] = true, true
				node.PVCs = append(node.PVCs, pvc)
			}
			continue
		}
		pvcOwner[pvc] = pod
		node.PVCs = append(node.PVCs, pvc)
	}
	pvcs := make([]string, 0, len(pvcOwner))
	for pvc := range pvcOwner {
		pvcs = append(pvcs, pvc)
	}
	volumeMetrics := map[string]map[string]prometheusSample{}
	for _, metric := range []string{"kubelet_volume_stats_capacity_bytes", "kubelet_volume_stats_available_bytes", "kubelet_volume_stats_used_bytes"} {
		volumeMetrics[metric] = map[string]prometheusSample{}
		if len(pvcs) == 0 {
			continue
		}
		values, err := get(metric, regexSelector(map[string]string{"namespace": namespace}, "persistentvolumeclaim", pvcs))
		if err != nil {
			continue
		}
		seen := map[string]bool{}
		for _, sample := range values {
			pvc := sample.Metric["persistentvolumeclaim"]
			node := nodes[pvcOwner[pvc]]
			if node == nil {
				continue
			}
			if !valid(sample) || seen[pvc] || sample.Metric["namespace"] != namespace || ambiguousPVCs[pvc] {
				delete(volumeMetrics[metric], pvc)
				seen[pvc] = true
				continue
			}
			seen[pvc] = true
			volumeMetrics[metric][pvc] = sample
		}
	}
	requestedPVCs := map[string]int64{}
	invalidRequests := map[string]bool{}
	var requests []prometheusSample
	var requestErr error
	if len(pvcs) > 0 {
		requests, requestErr = get("kube_persistentvolumeclaim_resource_requests_storage_bytes", regexSelector(map[string]string{"namespace": namespace}, "persistentvolumeclaim", pvcs))
	}
	if requestErr == nil {
		for _, sample := range requests {
			pvc := sample.Metric["persistentvolumeclaim"]
			if _, known := pvcOwner[pvc]; !known || sample.Metric["namespace"] != namespace {
				requestedPVCs = nil
				break
			}
			if _, duplicate := requestedPVCs[pvc]; duplicate || !valid(sample) || sample.Value <= 0 || ambiguousPVCs[pvc] {
				invalidRequests[pvc] = true
			}
			requestedPVCs[pvc] = int64(sample.Value)
		}
	}
	sizes, err := get("pg_database_size_bytes", appendRegexSelector(scope, "datname", r.Databases))
	sizesAvailable := err == nil
	databaseSizes := map[string]map[string]int64{}
	invalidSizes := map[string]bool{}
	if sizesAvailable {
		for _, sample := range sizes {
			pod, db := sample.Metric["pod"], sample.Metric["datname"]
			node := nodes[pod]
			wanted := false
			for _, name := range r.Databases {
				wanted = wanted || name == db
			}
			if node == nil {
				continue
			}
			if !valid(sample) || !wanted || sample.Metric["namespace"] != namespace || sample.Metric["service"] == "" {
				invalidSizes[pod] = true
				continue
			}
			if databaseSizes[pod] == nil {
				databaseSizes[pod] = map[string]int64{}
			}
			if _, duplicate := databaseSizes[pod][db]; duplicate {
				invalidSizes[pod] = true
			}
			databaseSizes[pod][db] = int64(sample.Value)
		}
	}
	for _, node := range nodes {
		completeVolume := len(node.PVCs) > 0 && !invalidMappings[node.Pod]
		oldest := now
		totals := map[string]int64{}
		for metric, values := range volumeMetrics {
			for _, pvc := range node.PVCs {
				sample, found := values[pvc]
				if !found || totals[metric] > math.MaxInt64-int64(sample.Value) {
					completeVolume = false
					continue
				}
				totals[metric] += int64(sample.Value)
				if sample.Timestamp.Before(oldest) {
					oldest = sample.Timestamp
				}
			}
		}
		capacity, available, used := totals["kubelet_volume_stats_capacity_bytes"], totals["kubelet_volume_stats_available_bytes"], totals["kubelet_volume_stats_used_bytes"]
		if completeVolume && capacity > 0 && available <= capacity && used <= capacity {
			node.CapacityBytes, node.AvailableBytes, node.UsedBytes, node.SampledAt = &capacity, &available, &used, &oldest
		} else {
			node.VolumeIssue = "Filesystem measurements are unavailable, stale or inconsistent."
		}
		var requestedTotal int64
		completeRequest := len(node.PVCs) > 0 && !invalidMappings[node.Pod]
		for _, pvc := range node.PVCs {
			size, found := requestedPVCs[pvc]
			if !found || invalidRequests[pvc] || requestedTotal > math.MaxInt64-size {
				completeRequest = false
				break
			}
			requestedTotal += size
		}
		if completeRequest {
			node.RequestedCapacityBytes = &requestedTotal
		}
		if sizesAvailable && !invalidSizes[node.Pod] && len(databaseSizes[node.Pod]) == len(r.Databases) {
			var size int64
			completeSize := true
			for _, value := range databaseSizes[node.Pod] {
				if size > math.MaxInt64-value {
					completeSize = false
					break
				}
				size += value
			}
			if completeSize && (node.UsedBytes == nil || size <= *node.UsedBytes) {
				node.ApplicationBytes = &size
			} else if completeSize {
				node.Issue = "Database and volume measurements are not yet consistent."
			}
		}
		if node.ApplicationBytes == nil && node.Issue == "" {
			node.Issue = "Per-database storage metrics not available"
		}
		sort.Strings(node.PVCs)
		result.Nodes = append(result.Nodes, *node)
	}
	sort.Slice(result.Nodes, func(i, j int) bool {
		a, b := result.Nodes[i], result.Nodes[j]
		if a.Role != b.Role {
			return map[string]int{"primary": 0, "replica": 1, "unknown": 2}[a.Role] < map[string]int{"primary": 0, "replica": 1, "unknown": 2}[b.Role]
		}
		return a.Pod < b.Pod
	})
	return result, nil
}
