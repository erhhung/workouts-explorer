package storage

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"
)

func TestStorageUsageObservesActualRolesAndPerNodeDatabaseSizes(t *testing.T) {
	for _, scenario := range []string{"normal", "failover", "requested", "missing-request", "stale-request", "duplicate-request", "missing-database", "database-ahead", "stale-volume", "duplicate-volume", "no-primary", "multiple-primaries", "anchor-down", "replica-down", "anchor-exporter-down", "stale-replica-volume", "stale-replica-role", "stale-replica-database", "missing-replica-timestamp", "no-exporters", "database-query-error", "volume-query-error", "multi-volume-missing", "unrelated-cluster", "ambiguous-owner", "foreign-member"} {
		t.Run(scenario, func(t *testing.T) {
			now := time.Date(2026, 11, 27, 12, 0, 0, 0, time.UTC)
			calls := 0
			server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				calls++
				query := r.URL.Query().Get("query")
				timestamp := strings.HasPrefix(query, "timestamp(")
				query = strings.TrimSuffix(strings.TrimPrefix(query, "timestamp("), ")")
				if strings.Count(query, `namespace=`) != 1 {
					t.Errorf("missing or duplicated namespace scope: %s", query)
				}
				metric := strings.Split(query, "{")[0]
				if (scenario == "no-exporters" && (metric == "pg_replication_is_replica" || metric == "pg_database_size_bytes")) || (scenario == "database-query-error" && metric == "pg_database_size_bytes") || (scenario == "volume-query-error" && metric == "kubelet_volume_stats_used_bytes") {
					w.WriteHeader(http.StatusServiceUnavailable)
					return
				}
				var values []map[string]any
				emit := func(labels map[string]string, value int64) {
					if scenario == "missing-replica-timestamp" && timestamp && labels["persistentvolumeclaim"] == "data-pg-2" && metric == "kubelet_volume_stats_used_bytes" {
						return
					}
					sampleTime := now
					if scenario == "stale-volume" && metric == "kubelet_volume_stats_used_bytes" {
						sampleTime = now.Add(-3 * time.Minute)
					}
					if scenario == "stale-request" && metric == "kube_persistentvolumeclaim_resource_requests_storage_bytes" {
						sampleTime = now.Add(-3 * time.Minute)
					}
					if labels["pod"] == "pg-2" && ((scenario == "stale-replica-role" && metric == "pg_replication_is_replica") || (scenario == "stale-replica-database" && metric == "pg_database_size_bytes")) || (scenario == "stale-replica-volume" && labels["persistentvolumeclaim"] == "data-pg-2" && metric == "kubelet_volume_stats_used_bytes") {
						sampleTime = now.Add(-3 * time.Minute)
					}
					if timestamp {
						value = sampleTime.Unix()
					}
					values = append(values, map[string]any{"metric": labels, "value": []any{now.Unix(), strconv.FormatInt(value, 10)}})
				}
				for i, pod := range []string{"pg-0", "pg-1", "pg-2"} {
					if ((scenario == "anchor-down" || scenario == "anchor-exporter-down") && i == 0 || scenario == "replica-down" && i == 2) && (metric == "pg_replication_is_replica" || metric == "pg_database_size_bytes" || scenario != "anchor-exporter-down" && strings.HasPrefix(metric, "kubelet_volume_stats_")) {
						continue
					}
					labels := map[string]string{"__name__": metric, "namespace": "postgresql", "pod": pod, "service": "pg-metrics", "job": "pg"}
					pvc := "data-" + pod
					switch metric {
					case "kube_pod_owner":
						if strings.Contains(query, `pod="pg-0"`) && i != 0 {
							continue
						}
						labels["owner_name"], labels["owner_kind"], labels["owner_is_controller"] = "pg", "StatefulSet", "true"
						if scenario == "foreign-member" && i == 2 {
							labels["owner_name"] = "unrelated"
						}
						emit(labels, 1)
						if scenario == "ambiguous-owner" && i == 0 {
							emit(labels, 1)
						}
					case "kube_pod_spec_volumes_persistentvolumeclaims_info":
						if strings.Contains(query, `persistentvolumeclaim="data-pg-0"`) && i != 0 {
							continue
						}
						labels["persistentvolumeclaim"] = pvc
						emit(labels, 1)
						if scenario == "multi-volume-missing" && i == 0 && !strings.Contains(query, `persistentvolumeclaim="data-pg-0"`) {
							labels = map[string]string{"__name__": metric, "namespace": "postgresql", "pod": pod, "persistentvolumeclaim": "wal-pg-0"}
							emit(labels, 1)
						}
					case "pg_replication_is_replica":
						if strings.Contains(query, `pod="pg-0"`) && i != 0 {
							continue
						}
						replica := int64(1)
						primary := 0
						if scenario == "failover" || scenario == "anchor-down" || scenario == "anchor-exporter-down" {
							primary = 1
						}
						if i == primary && scenario != "no-primary" {
							replica = 0
						}
						if scenario == "multiple-primaries" && i == 1 {
							replica = 0
						}
						emit(labels, replica)
					case "pg_database_size_bytes":
						if scenario == "missing-database" && i == 1 {
							continue
						}
						labels["datname"] = "osm"
						size := int64(10-i) * (1 << 30)
						if scenario == "database-ahead" && i == 0 {
							size = 49 * (1 << 30)
						}
						emit(labels, size)
					default:
						if metric == "kube_persistentvolumeclaim_resource_requests_storage_bytes" && scenario == "missing-request" {
							continue
						}
						labels = map[string]string{"__name__": metric, "namespace": "postgresql", "persistentvolumeclaim": pvc, "node": pod}
						value := int64(50) * (1 << 30)
						if scenario == "requested" && metric == "kubelet_volume_stats_capacity_bytes" {
							value -= 64 * (1 << 20)
						}
						if metric == "kubelet_volume_stats_used_bytes" {
							value = 36 * (1 << 30)
						}
						if metric == "kubelet_volume_stats_available_bytes" {
							value = 14 * (1 << 30)
							if scenario == "requested" {
								value -= 64 * (1 << 20)
							}
						}
						emit(labels, value)
						if scenario == "duplicate-volume" && i == 0 {
							emit(labels, value)
						}
						if scenario == "duplicate-request" && metric == "kube_persistentvolumeclaim_resource_requests_storage_bytes" {
							emit(labels, value)
						}
					}
				}
				if scenario == "unrelated-cluster" && (metric == "pg_replication_is_replica" || metric == "pg_database_size_bytes") {
					// An out-of-scope series must never become a member or affect accounting.
					emit(map[string]string{"__name__": metric, "namespace": "postgresql", "pod": "unrelated-pg-0", "service": "other", "datname": "osm"}, 0)
				}
				_ = json.NewEncoder(w).Encode(map[string]any{"status": "success", "data": map[string]any{"resultType": "vector", "result": values}})
			}))
			defer server.Close()
			reader := StorageUsageReader{PrometheusURL: server.URL, SelectorLabels: map[string]string{"namespace": "postgresql", "persistentvolumeclaim": "data-pg-0"}, Databases: []string{"osm"}, HTTPClient: server.Client(), Now: func() time.Time { return now }}
			value, err := reader.Read(context.Background())
			if scenario == "ambiguous-owner" || scenario == "foreign-member" {
				if err == nil {
					t.Fatal("unsafe cluster membership accepted")
				}
				return
			}
			if err != nil {
				t.Fatal(err)
			}
			first := "pg-0"
			if scenario == "failover" || scenario == "anchor-down" || scenario == "anchor-exporter-down" {
				first = "pg-1"
			}
			ambiguousPrimary := scenario == "no-primary" || scenario == "multiple-primaries" || scenario == "no-exporters"
			if !value.Configured || len(value.Nodes) != 3 || (!ambiguousPrimary && (value.Nodes[0].Pod != first || value.Nodes[0].Role != "primary")) {
				t.Fatalf("incorrect current primary/membership: %+v", value)
			}
			if (value.Issue != "") != ambiguousPrimary {
				t.Fatalf("incorrect topology warning: %+v", value)
			}
			for _, node := range value.Nodes {
				unknownRole := scenario == "no-exporters" || (scenario == "multiple-primaries" && node.Pod != "pg-2") || ((scenario == "anchor-down" || scenario == "anchor-exporter-down") && node.Pod == "pg-0") || ((scenario == "replica-down" || scenario == "stale-replica-role") && node.Pod == "pg-2")
				if (node.Role == "unknown") != unknownRole {
					t.Fatalf("incorrect per-node role: %+v", node)
				}
				capacity, available := int64(50*(1<<30)), int64(14*(1<<30))
				if scenario == "requested" {
					capacity -= 64 * (1 << 20)
					available -= 64 * (1 << 20)
				}
				missingVolume := scenario == "stale-volume" || scenario == "volume-query-error" || ((scenario == "duplicate-volume" || scenario == "multi-volume-missing" || scenario == "anchor-down") && node.Pod == "pg-0") || ((scenario == "replica-down" || scenario == "stale-replica-volume" || scenario == "missing-replica-timestamp") && node.Pod == "pg-2")
				if missingVolume {
					if node.CapacityBytes != nil || node.AvailableBytes != nil || node.UsedBytes != nil || node.SampledAt != nil || node.VolumeIssue == "" {
						t.Fatalf("missing/ambiguous filesystem measurements fabricated: %+v", node)
					}
				} else if node.CapacityBytes == nil || *node.CapacityBytes != capacity || node.UsedBytes == nil || *node.UsedBytes != 36*(1<<30) || node.AvailableBytes == nil || *node.AvailableBytes != available || node.SampledAt == nil || !node.SampledAt.Equal(now) || node.VolumeIssue != "" {
					t.Fatalf("incorrect filesystem accounting: %+v", node)
				}
				if scenario == "missing-request" || scenario == "stale-request" || scenario == "duplicate-request" || ((scenario == "duplicate-volume" || scenario == "multi-volume-missing") && node.Pod == "pg-0") {
					if node.RequestedCapacityBytes != nil {
						t.Fatal("unavailable request size was fabricated")
					}
				} else if node.RequestedCapacityBytes == nil || *node.RequestedCapacityBytes != 50*(1<<30) {
					t.Fatalf("incorrect requested size: %+v", node)
				}
				unavailable := scenario == "no-exporters" || scenario == "database-query-error" || (scenario == "missing-database" && node.Pod == "pg-1") || (scenario == "database-ahead" && node.Pod == "pg-0") || ((scenario == "anchor-down" || scenario == "anchor-exporter-down") && node.Pod == "pg-0") || ((scenario == "replica-down" || scenario == "stale-replica-database") && node.Pod == "pg-2")
				if unavailable {
					if node.ApplicationBytes != nil || node.Issue == "" {
						t.Fatal("missing/inconsistent database sizes presented as real zeroes")
					}
					continue
				}
				expected := map[string]int64{"pg-0": 10 * (1 << 30), "pg-1": 9 * (1 << 30), "pg-2": 8 * (1 << 30)}[node.Pod]
				if node.ApplicationBytes == nil || *node.ApplicationBytes != expected {
					t.Fatalf("per-node size replaced by another node's value: %+v", node)
				}
			}
			previous := calls
			if _, err := reader.Read(context.Background()); err != nil || calls != previous {
				t.Fatal("storage snapshot was not cached")
			}
		})
	}
}

func TestStorageUsageDisabledNeedsNoExternalConnection(t *testing.T) {
	reader := StorageUsageReader{}
	value, err := reader.Read(context.Background())
	if err != nil || value.Configured || value.Nodes == nil {
		t.Fatalf("disabled storage read: %+v %v", value, err)
	}
}
