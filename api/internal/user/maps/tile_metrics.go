package maps

import (
	"compress/gzip"
	"context"
	"io"
	"net/http"
	"time"

	apicore "github.com/erhhung/workouts-explorer/api/internal/common"
	"go.opentelemetry.io/otel"
	"go.opentelemetry.io/otel/attribute"
	"go.opentelemetry.io/otel/metric"
)

func recordTileForwarding(ctx context.Context, kind string, result apicore.MapTileResult) {
	if result.ForwardStarted.IsZero() {
		return
	}
	duration, err := otel.Meter("github.com/erhhung/workouts-explorer/api").Float64Histogram(
		"workouts.api.tile.duration", metric.WithDescription("Private tile forwarding through response body write"),
		metric.WithUnit("s"), metric.WithExplicitBucketBoundaries(.01, .05, .1, .25, .5, 1, 2.5, 5, 10))
	if err != nil {
		otel.Handle(err)
		return
	}
	duration.Record(ctx, time.Since(result.ForwardStarted).Seconds(), metric.WithAttributes(
		attribute.String("tile_kind", kind), attribute.String("outcome", result.Outcome),
		attribute.Int("http.response.status_code", result.Status)))
}

func WriteMapTileResult(w http.ResponseWriter, r *http.Request, kind string, result apicore.MapTileResult, authorize func() bool) {
	defer func() { recordTileForwarding(r.Context(), kind, result) }()
	apicore.PrivateTileHeaders(w)
	w.Header().Del("Content-Length")
	w.Header().Del("Content-Encoding")
	var encoder *gzip.Writer
	if result.Status == http.StatusOK && len(result.Body) >= MinimumTileGzipBytes && AcceptsTileGzip(r.Header) {
		if r.Context().Err() == nil {
			select {
			case encoder = <-TileCompressors:
				defer func() {
					if encoder != nil {
						encoder.Reset(io.Discard)
					}
					TileCompressors <- encoder
				}()
				if r.Context().Err() == nil {
					if encoder == nil {
						encoder, _ = gzip.NewWriterLevel(w, gzip.BestSpeed)
					} else {
						encoder.Reset(w)
					}
				}
			case <-r.Context().Done():
			}
		}
		if r.Context().Err() != nil {
			result.Status, result.Outcome = http.StatusServiceUnavailable, "canceled"
		}
	}
	if result.Status == http.StatusOK {
		if authorize == nil {
			result.Status, result.Outcome = http.StatusServiceUnavailable, "authorization_error"
		} else if !authorize() {
			// Authorization owns its problem response, not a forwarding outcome.
			result.ForwardStarted = time.Time{}
			return
		}
	}
	if result.Status != http.StatusOK {
		if result.Status == http.StatusServiceUnavailable {
			w.Header().Set("Retry-After", "1")
			apicore.WriteProblem(w, r, result.Status, "Service Unavailable", "private map tiles are temporarily unavailable")
		} else {
			apicore.WriteProblem(w, r, http.StatusBadGateway, "Bad Gateway", "private map tiles are temporarily unavailable")
		}
		return
	}
	w.Header().Set("Content-Type", "application/vnd.mapbox-vector-tile")
	if encoder != nil {
		w.Header().Set("Content-Encoding", "gzip")
	}
	w.WriteHeader(http.StatusOK)
	if encoder != nil {
		_, writeErr := encoder.Write(result.Body)
		closeErr := encoder.Close()
		if writeErr != nil || closeErr != nil {
			result.Outcome = "write_error"
		}
	} else if _, err := w.Write(result.Body); err != nil {
		result.Outcome = "write_error"
	}
}
