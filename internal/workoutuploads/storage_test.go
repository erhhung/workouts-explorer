package workoutuploads

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/google/uuid"
)

const testFilename = "HealthAutoExport-2026-12-17.json"

func TestDurableReceiveAndExclusiveFileIdentity(t *testing.T) {
	root := t.TempDir()
	storage, err := OpenStorage(root)
	if err != nil {
		t.Fatal(err)
	}
	defer storage.Close()
	id := uuid.New()
	data := []byte(`{"data":{"workouts":[]}}`)
	receipt, err := storage.Receive(context.Background(), "demo.user", id, testFilename, int64(len(data)), bytes.NewReader(data))
	if err != nil || !receipt.Created || receipt.Bytes != int64(len(data)) || receipt.Checksum != sha256.Sum256(data) {
		t.Fatal(receipt, err)
	}
	if document, err := storage.ReadDocument(context.Background(), "demo.user", id, testFilename, int64(len(data)), receipt.Checksum); err != nil || len(document.Workouts) != 0 {
		t.Fatal("accepted document could not be read", document, err)
	}
	if _, err := storage.ReadDocument(context.Background(), "demo.user", id, testFilename, int64(len(data)), [32]byte{}); err == nil {
		t.Fatal("mismatched receipt accepted")
	}
	batch, _ := ScratchBatchPath(root, "demo.user", id)
	actual, err := os.ReadFile(filepath.Join(batch, testFilename))
	if err != nil || !bytes.Equal(actual, data) {
		t.Fatal(string(actual), err)
	}
	receipt, err = storage.Receive(context.Background(), "demo.user", id, testFilename, 5, strings.NewReader("other"))
	if !errors.Is(err, os.ErrExist) || receipt.Created {
		t.Fatal("existing input replaced", receipt, err)
	}
	actual, _ = os.ReadFile(filepath.Join(batch, testFilename))
	if !bytes.Equal(actual, data) {
		t.Fatal("durable bytes changed")
	}
	if err := storage.RemoveFile("demo.user", id, testFilename); err != nil {
		t.Fatal(err)
	}
	if err := storage.RemoveFile("demo.user", id, testFilename); err != nil {
		t.Fatal("cleanup not idempotent", err)
	}
	if err := storage.RemoveBatch("demo.user", id); err != nil {
		t.Fatal(err)
	}
	if err := storage.RemoveBatch("demo.user", id); err != nil {
		t.Fatal("batch cleanup not idempotent", err)
	}
}

func TestReceiveLimitsAndInterruptedBodies(t *testing.T) {
	for _, test := range []struct {
		name     string
		declared int64
		body     io.Reader
		want     error
		created  bool
	}{
		{"empty", 0, strings.NewReader(""), ErrFileSize, false},
		{"oversized declaration", MaxHealthAutoExportBytes + 1, strings.NewReader(""), ErrFileLimit, false},
		{"negative declaration", -1, strings.NewReader(""), ErrFileLimit, false},
		{"short body", 5, strings.NewReader("four"), ErrFileSize, true},
		{"long body", 4, strings.NewReader("excess"), ErrFileSize, true},
		{"transport failure", 5, io.MultiReader(strings.NewReader("one"), errorReader{}), io.ErrUnexpectedEOF, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			root := t.TempDir()
			storage, err := OpenStorage(root)
			if err != nil {
				t.Fatal(err)
			}
			defer storage.Close()
			id := uuid.New()
			receipt, err := storage.Receive(context.Background(), "demo", id, testFilename, test.declared, test.body)
			if !errors.Is(err, test.want) || receipt.Created != test.created {
				t.Fatal(receipt, err)
			}
			if receipt.Checksum != [32]byte{} {
				t.Fatal("failed input received a readiness checksum")
			}
			batch, _ := ScratchBatchPath(root, "demo", id)
			if info, err := os.Stat(filepath.Join(batch, testFilename)); err == nil && info.Size() > test.declared {
				t.Fatal("wrote beyond declared byte budget")
			}
		})
	}
}

type errorReader struct{}

func (errorReader) Read([]byte) (int, error) { return 0, io.ErrUnexpectedEOF }

func TestReceiveCancellationAndPathIsolation(t *testing.T) {
	root := t.TempDir()
	outside := t.TempDir()
	storage, err := OpenStorage(root)
	if err != nil {
		t.Fatal(err)
	}
	defer storage.Close()
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	receipt, err := storage.Receive(ctx, "demo", uuid.New(), testFilename, 1, strings.NewReader("x"))
	if !errors.Is(err, context.Canceled) || receipt.Created {
		t.Fatal(receipt, err)
	}
	for _, name := range []string{"../" + testFilename, "other.json", "HealthAutoExport-0000-01-01.json", "HealthAutoExport-2026-02-30.json"} {
		receipt, err := storage.Receive(context.Background(), "demo", uuid.New(), name, 1, strings.NewReader("x"))
		if err == nil || receipt.Created {
			t.Fatal("unsafe/unrecognized filename", name, receipt, err)
		}
	}
	if err := os.Symlink(outside, filepath.Join(root, "uploads")); err != nil {
		t.Fatal(err)
	}
	receipt, err = storage.Receive(context.Background(), "demo", uuid.New(), testFilename, 1, strings.NewReader("x"))
	if err == nil || receipt.Created {
		t.Fatal("escaped scratch root", receipt, err)
	}
	entries, err := os.ReadDir(outside)
	if err != nil || len(entries) != 0 {
		t.Fatal("wrote outside root", entries, err)
	}
}
