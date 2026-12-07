package common

import (
	"errors"
	"io"
	"os"

	"golang.org/x/sys/unix"
)

func ReadPrivateRegularFile(path string, maximum int64) ([]byte, error) {
	descriptor, err := unix.Open(path, unix.O_RDONLY|unix.O_CLOEXEC|unix.O_NOFOLLOW, 0)
	if err != nil {
		return nil, err
	}
	file := os.NewFile(uintptr(descriptor), path)
	if file == nil {
		_ = unix.Close(descriptor)
		return nil, errors.New("invalid file descriptor")
	}
	defer file.Close()
	var stat unix.Stat_t
	if err := unix.Fstat(descriptor, &stat); err != nil || stat.Mode&unix.S_IFMT != unix.S_IFREG {
		return nil, errors.New("file is not private and regular")
	}
	groups, err := os.Getgroups()
	if err != nil {
		return nil, errors.New("file groups are unavailable")
	}
	groups = append(groups, os.Getegid())
	if !PrivateFileModeAllowed(&stat, os.Geteuid(), groups) {
		return nil, errors.New("file is not private to the current user or groups")
	}
	value, err := io.ReadAll(io.LimitReader(file, maximum+1))
	if err != nil || int64(len(value)) > maximum {
		return nil, errors.New("file exceeds the allowed size")
	}
	return value, nil
}

func PrivateFileModeAllowed(stat *unix.Stat_t, userID int, groupIDs []int) bool {
	mode := stat.Mode
	if int(stat.Uid) == userID {
		return mode&0o077 == 0
	}
	if mode&0o037 != 0 || mode&0o040 == 0 {
		return false
	}
	for _, groupID := range groupIDs {
		if int(stat.Gid) == groupID {
			return true
		}
	}
	return false
}
