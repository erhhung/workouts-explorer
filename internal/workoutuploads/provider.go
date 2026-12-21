package workoutuploads

import (
	"errors"
	"regexp"
	"time"
)

var ErrUnrecognizedFilename = errors.New("One or more upload files do not have a recognized filename pattern.")

const HealthAutoExportJSON = "health-auto-export-json"
const HealthAutoExportJSONLabel = "Health Auto Export JSON"
const MaxHealthAutoExportBytes int64 = 64 << 20

var healthAutoExportFilename = regexp.MustCompile(`^HealthAutoExport-([0-9]{4}-[0-9]{2}-[0-9]{2})\.json$`)

type Format struct {
	ID, Label  string
	ExportDate time.Time
}

func RecognizeFilename(name string) (Format, error) {
	if match := healthAutoExportFilename.FindStringSubmatch(name); match != nil {
		date, err := time.Parse(time.DateOnly, match[1])
		if err == nil && date.Year() > 0 {
			return Format{ID: HealthAutoExportJSON, Label: HealthAutoExportJSONLabel, ExportDate: date}, nil
		}
	}
	return Format{}, ErrUnrecognizedFilename
}

type Selection struct {
	Name  string
	Bytes int64
}
type PlannedFile struct {
	Selection
	Ordinal int
	Format  Format
}
type PlannedBatch struct {
	FormatID string
	Files    []PlannedFile
}

// PlanSelection validates the whole selection before exposing any transfer plan.
// Registry order is first appearance; each provider retains native selection order.
func PlanSelection(files []Selection) ([]PlannedBatch, error) {
	var batches []PlannedBatch
	indexes := map[string]int{}
	seen := map[string]map[string]bool{}
	for _, file := range files {
		format, err := RecognizeFilename(file.Name)
		if err != nil {
			return nil, err
		}
		index, exists := indexes[format.ID]
		if !exists {
			index = len(batches)
			indexes[format.ID] = index
			batches = append(batches, PlannedBatch{FormatID: format.ID})
			seen[format.ID] = map[string]bool{}
		}
		if seen[format.ID][file.Name] {
			return nil, errors.New("duplicate filename within upload batch")
		}
		seen[format.ID][file.Name] = true
		batches[index].Files = append(batches[index].Files, PlannedFile{Selection: file, Format: format})
	}
	ordinal := 0
	for i := range batches {
		for j := range batches[i].Files {
			ordinal++
			batches[i].Files[j].Ordinal = ordinal
		}
	}
	return batches, nil
}
