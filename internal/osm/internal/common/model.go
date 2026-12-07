package common

import (
	"regexp"
	"strings"
	"time"
)

type StorageObservation struct {
	CheckedAt         time.Time
	SampledAt         time.Time
	PostgresPrimary   string
	Namespace         string
	PodName           string
	NodeName          string
	PVCName           string
	CapacityBytes     int64
	FreeBytes         int64
	RequiredFreeBytes int64
}

var databaseURLPattern = regexp.MustCompile(`(?i)postgres(?:ql)?://[^\s]+`)

func SafeFailure(err error) string {
	message := databaseURLPattern.ReplaceAllString(err.Error(), "[redacted database URL]")
	message = strings.Map(func(r rune) rune {
		if r < 0x20 || r == 0x7f {
			return ' '
		}
		return r
	}, message)
	message = strings.Join(strings.Fields(message), " ")
	runes := []rune(message)
	if len(runes) > 512 {
		message = string(runes[:512])
	}
	return message
}
