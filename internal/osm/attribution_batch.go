package osm

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5"
)

func attributionBatchStage(stage string) bool {
	return stage == "attribute-parks-tags" || stage == "attribute-education" || stage == "attribute-slivers"
}

// Only execution limits change; canonical SQL keeps its retained semantic fence.
func attributionBatchSQL(stage, source string, size int) (string, error) {
	maximum := 750000
	if stage == "attribute-slivers" {
		maximum = 500000
	}
	if !attributionBatchStage(stage) || size < 1 || size > maximum {
		return "", errors.New("invalid attribution batch policy")
	}
	limit := strconv.Itoa(size)
	if stage == "attribute-slivers" {
		declaration := "batch_size constant integer := 500000;"
		if strings.Count(source, declaration) != 1 {
			return "", errors.New("unexpected sliver batch declaration")
		}
		return strings.Replace(source, declaration, "batch_size constant integer := "+limit+";", 1), nil
	}
	for _, replacement := range []struct {
		old, next string
		count     int
	}{
		{"(cursor_rows + 750000 - 1) / 750000", "(cursor_rows + " + limit + " - 1) / " + limit, 1},
		{"(phase_rows + 750000 - 1) / 750000", "(phase_rows + " + limit + " - 1) / " + limit, 1},
		{"LIMIT 750000;", "LIMIT " + limit + ";", 1},
		{"'batch_size', 750000,", "'batch_size', " + limit + ",", 2},
	} {
		if strings.Count(source, replacement.old) != replacement.count {
			return "", fmt.Errorf("unexpected %s batch template", stage)
		}
		source = strings.ReplaceAll(source, replacement.old, replacement.next)
	}
	return source, nil
}

func (p CommandPipeline) attributionBatchFile(stage string, size int, filtered string) (string, func(), error) {
	source, err := os.ReadFile(filepath.Join(p.Root, "batches", pipelineSQLFiles[stage]))
	if err != nil {
		return "", nil, err
	}
	if size == 0 {
		size = initialBatchSizes[stage]
	}
	rendered, err := attributionBatchSQL(stage, string(source), size)
	if err != nil {
		return "", nil, err
	}
	directory := ""
	if filtered != "" {
		directory = filepath.Dir(filtered)
	}
	file, err := os.CreateTemp(directory, "osm-"+stage+"-*.sql")
	if err != nil {
		return "", nil, err
	}
	remove := func() { _ = os.Remove(file.Name()) }
	_, writeErr := file.WriteString(rendered)
	closeErr := file.Close()
	if err := errors.Join(writeErr, closeErr); err != nil {
		remove()
		return "", nil, err
	}
	return file.Name(), remove, nil
}

// Replan progress without moving the UUID cursor or changing committed batch counts.
func (s PostgreSQLUpdateStore) PlanAttributionBatch(ctx context.Context, generation Generation, stage string, size int) (json.RawMessage, error) {
	maximum := 750000
	if stage == "attribute-slivers" {
		maximum = 500000
	}
	if !attributionBatchStage(stage) || size < 1 || size > maximum || generation.ID < 1 || generation.SchemaName != fmt.Sprintf("osm_build_%d", generation.ID) {
		return nil, errors.New("invalid attribution batch identity")
	}
	tx, err := s.Pool.Begin(ctx)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	var cursor json.RawMessage
	var batches int64
	err = tx.QueryRow(ctx, `SELECT checkpoint.cursor,checkpoint.batch_count FROM osm_catalog.generation_stages checkpoint
        JOIN osm_catalog.generations generation ON generation.id=checkpoint.generation_id
        WHERE generation.id=$1 AND generation.region_id=$2 AND generation.schema_name::text=$3
        AND generation.state IN('building','evaluating') AND checkpoint.stage=$4 AND checkpoint.state='running'
        AND ($5='' OR generation.control_job_id=NULLIF($5,'')::uuid) FOR UPDATE OF checkpoint`,
		generation.ID, generation.RegionID, generation.SchemaName, stage, s.ControlJobID).Scan(&cursor, &batches)
	if err != nil {
		return nil, err
	}
	var fields struct {
		Phase string `json:"phase"`
		Last  string `json:"last_segment_id"`
		Size  int64  `json:"batch_size"`
		Index int64  `json:"batch_index"`
	}
	if err := json.Unmarshal(cursor, &fields); err != nil {
		return nil, err
	}
	if fields.Size == int64(size) {
		return cursor, nil
	}
	table := "path_segments"
	if stage == "attribute-slivers" {
		switch fields.Phase {
		case "", "discover":
		case "apply":
			table = "locality_scope_slivers"
		default:
			return nil, errors.New("unknown attribution sliver phase")
		}
	}
	var total, consumed int64
	query := `SELECT count(*),count(*) FILTER(WHERE segment_id<=NULLIF($1,'')::uuid) FROM ` + pgx.Identifier{generation.SchemaName, table}.Sanitize()
	if err := tx.QueryRow(ctx, query, fields.Last).Scan(&total, &consumed); err != nil {
		return nil, err
	}
	index := fields.Index
	if index < 1 {
		oldSize := fields.Size
		if oldSize < 1 {
			oldSize = int64(size)
		}
		index = (consumed+oldSize-1)/oldSize + 1
	}
	plannedTotal := index + (total-consumed+int64(size)-1)/int64(size)
	var values map[string]json.RawMessage
	if err := json.Unmarshal(cursor, &values); err != nil {
		return nil, err
	}
	for key, value := range map[string]int64{"batch_size": int64(size), "batch_index": index, "batch_total": plannedTotal} {
		values[key], _ = json.Marshal(value)
	}
	cursor, err = json.Marshal(values)
	if err != nil {
		return nil, err
	}
	command, err := tx.Exec(ctx, `UPDATE osm_catalog.generation_stages SET cursor=$3::jsonb
        WHERE generation_id=$1 AND stage=$2 AND state='running' AND batch_count=$4`, generation.ID, stage, cursor, batches)
	if err != nil {
		return nil, err
	}
	if command.RowsAffected() != 1 {
		return nil, errors.New("attribution checkpoint changed while replanning")
	}
	if err := tx.Commit(ctx); err != nil {
		return nil, err
	}
	return cursor, nil
}
