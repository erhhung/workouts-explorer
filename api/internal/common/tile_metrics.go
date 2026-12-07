package common

import (
	"context"
	"net/http"
	"strings"

	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
)

type mapTileMetrics struct {
	events    metric.Int64Counter
	active    metric.Int64UpDownCounter
	occupied  metric.Int64UpDownCounter
	queued    metric.Int64UpDownCounter
	queueWait metric.Float64Histogram
}

func newMapTileMetrics() mapTileMetrics {
	meter := otel.Meter("github.com/erhhung/workouts-explorer/api")
	var m mapTileMetrics
	var err error
	m.events, err = meter.Int64Counter("workouts.api.tile.events", metric.WithDescription("Bounded private tile cache and request outcomes"))
	if err != nil {
		otel.Handle(err)
	}
	m.active, err = meter.Int64UpDownCounter("workouts.api.tile.active", metric.WithDescription("Active private tile upstream calls"))
	if err != nil {
		otel.Handle(err)
	}
	m.occupied, err = meter.Int64UpDownCounter("workouts.api.tile.occupied", metric.WithDescription("Private tile render and delivery body slots"))
	if err != nil {
		otel.Handle(err)
	}
	m.queued, err = meter.Int64UpDownCounter("workouts.api.tile.queued", metric.WithDescription("Queued distinct private tile jobs"))
	if err != nil {
		otel.Handle(err)
	}
	m.queueWait, err = meter.Float64Histogram("workouts.api.tile.queue.duration", metric.WithUnit("s"),
		metric.WithExplicitBucketBoundaries(.01, .05, .1, .25, .5, 1, 2, 3))
	if err != nil {
		otel.Handle(err)
	}
	return m
}

func (m mapTileMetrics) Event(ctx context.Context, key MapTileKey, outcome string) {
	m.events.Add(ctx, 1, metric.WithAttributes(attribute.String("tile_kind", key.Kind()), attribute.String("outcome", outcome)))
}

func PrivateTileHeaders(w http.ResponseWriter) {
	w.Header().Set("Cache-Control", "private, no-store")
	vary := strings.Join(w.Header().Values("Vary"), ", ")
	for _, token := range []string{"Cookie", "Authorization", "Accept-Encoding"} {
		found := false
		for _, existing := range strings.Split(vary, ",") {
			if strings.EqualFold(strings.TrimSpace(existing), token) || strings.TrimSpace(existing) == "*" {
				found = true
				break
			}
		}
		if !found {
			if vary != "" {
				vary += ", "
			}
			vary += token
		}
	}
	w.Header().Set("Vary", vary)
	w.Header().Set("X-Content-Type-Options", "nosniff")
}
