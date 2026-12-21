package workoutuploads

import (
	"context"
	"crypto/sha256"
	"errors"
	"io"
	"os"
	"path/filepath"

	"github.com/erhhung/workouts-explorer/internal/healthautoexport"
	"github.com/google/uuid"
	"golang.org/x/sys/unix"
)

var (
	ErrFileSize  = errors.New("upload body does not match its declared size")
	ErrFileLimit = errors.New("upload exceeds the supported file size")
)

type Receipt struct {
	Bytes    int64
	Checksum [sha256.Size]byte
	Created  bool
}

// Storage confines all operations to an already-mounted scratch filesystem.
// Callers retain the database receiving fence until acceptance or cleanup completes.
type Storage struct{ root *os.Root }

func OpenStorage(path string) (*Storage, error) {
	if !filepath.IsAbs(path) || filepath.Clean(path) != path || path == string(filepath.Separator) {
		return nil, errors.New("invalid scratch storage root")
	}
	root, err := os.OpenRoot(path)
	if err != nil {
		return nil, err
	}
	return &Storage{root: root}, nil
}
func (s *Storage) Close() error { return s.root.Close() }

// ReadDocument revalidates the durable receipt before normalized data can enter
// an ingest transaction. Database claims, not directory enumeration, choose input.
func (s *Storage) ReadDocument(ctx context.Context, username string, batch uuid.UUID, name string, expected int64, checksum [sha256.Size]byte) (healthautoexport.Document, error) {
	var document healthautoexport.Document
	if expected <= 0 || expected > MaxHealthAutoExportBytes {
		return document, ErrFileLimit
	}
	if _, err := RecognizeFilename(name); err != nil {
		return document, err
	}
	directory, err := relativeBatch(username, batch)
	if err != nil {
		return document, err
	}
	file, err := s.root.Open(filepath.Join(directory, name))
	if err != nil {
		return document, err
	}
	defer file.Close()
	info, err := file.Stat()
	if err != nil {
		return document, err
	}
	if !info.Mode().IsRegular() || info.Size() != expected {
		return document, ErrFileSize
	}
	hash := sha256.New()
	document, err = healthautoexport.Parse(io.TeeReader(io.LimitReader(contextReader{ctx: ctx, reader: file}, expected+1), hash))
	if err != nil {
		return healthautoexport.Document{}, err
	}
	var actual [sha256.Size]byte
	copy(actual[:], hash.Sum(nil))
	if actual != checksum {
		return healthautoexport.Document{}, errors.New("upload receipt checksum mismatch")
	}
	if err = ctx.Err(); err != nil {
		return healthautoexport.Document{}, err
	}
	return document, nil
}

func relativeBatch(username string, batch uuid.UUID) (string, error) {
	path, err := ScratchBatchPath("/scratch", username, batch)
	if err != nil {
		return "", err
	}
	return filepath.Rel("/scratch", path)
}

func (s *Storage) AvailableBytes() (uint64, error) {
	file, err := s.root.Open(".")
	if err != nil {
		return 0, err
	}
	defer file.Close()
	var info unix.Statfs_t
	if err = unix.Fstatfs(int(file.Fd()), &info); err != nil {
		return 0, err
	}
	return info.Bavail * uint64(info.Bsize), nil
}

func (s *Storage) Receive(ctx context.Context, username string, batch uuid.UUID, name string, expected int64, body io.Reader) (receipt Receipt, err error) {
	if expected < 0 || expected > MaxHealthAutoExportBytes {
		return receipt, ErrFileLimit
	}
	if expected == 0 {
		return receipt, ErrFileSize
	}
	if _, err = RecognizeFilename(name); err != nil {
		return receipt, err
	}
	directory, err := relativeBatch(username, batch)
	if err != nil {
		return receipt, err
	}
	if err = ctx.Err(); err != nil {
		return receipt, err
	}
	if err = s.root.MkdirAll(directory, 0700); err != nil {
		return receipt, err
	}
	file, err := s.root.OpenFile(filepath.Join(directory, name), os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0600)
	if err != nil {
		return receipt, err
	}
	receipt.Created = true
	defer func() {
		if file != nil {
			_ = file.Close()
		}
	}()
	hash := sha256.New()
	reader := contextReader{ctx: ctx, reader: body}
	receipt.Bytes, err = io.Copy(io.MultiWriter(file, hash), io.LimitReader(reader, expected))
	if err != nil {
		return receipt, err
	}
	if receipt.Bytes != expected {
		return receipt, ErrFileSize
	}
	var extra [1]byte
	if _, err = io.ReadFull(reader, extra[:]); err != io.EOF {
		if err == nil {
			err = ErrFileSize
		}
		return receipt, err
	}
	if err = ctx.Err(); err != nil {
		return receipt, err
	}
	if err = file.Sync(); err != nil {
		return receipt, err
	}
	if err = file.Close(); err != nil {
		return receipt, err
	}
	file = nil
	for path := directory; ; path = filepath.Dir(path) {
		if err = s.syncDirectory(path); err != nil {
			return receipt, err
		}
		if path == "." {
			break
		}
	}
	if err = ctx.Err(); err != nil {
		return receipt, err
	}
	copy(receipt.Checksum[:], hash.Sum(nil))
	return receipt, nil
}

// RemoveFile is called only while the matching receiving/cleanup row is locked.
// A failed or superseded receiver must not unlink a newer attempt's pathname.
func (s *Storage) RemoveFile(username string, batch uuid.UUID, name string) error {
	if _, err := RecognizeFilename(name); err != nil {
		return err
	}
	directory, err := relativeBatch(username, batch)
	if err != nil {
		return err
	}
	err = s.root.Remove(filepath.Join(directory, name))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	if err != nil {
		return err
	}
	return s.syncDirectory(directory)
}

func (s *Storage) RemoveBatch(username string, batch uuid.UUID) error {
	directory, err := relativeBatch(username, batch)
	if err != nil {
		return err
	}
	if err = s.root.RemoveAll(directory); err != nil {
		return err
	}
	err = s.syncDirectory(filepath.Dir(directory))
	if errors.Is(err, os.ErrNotExist) {
		return nil
	}
	return err
}

func (s *Storage) syncDirectory(path string) error {
	file, err := s.root.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()
	return file.Sync()
}

type contextReader struct {
	ctx    context.Context
	reader io.Reader
}

func (r contextReader) Read(buffer []byte) (int, error) {
	if err := r.ctx.Err(); err != nil {
		return 0, err
	}
	return r.reader.Read(buffer)
}
