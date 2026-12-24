package platform

import (
	"errors"
	"fmt"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"

	"golang.org/x/sys/unix"
)

// IsSymlink reports whether path itself is a symbolic link.
func IsSymlink(path string) bool {
	info, err := os.Lstat(path) // Stat would look at what the link points to.
	return err == nil && info.Mode()&fs.ModeSymlink != 0
}

// CopyFile copies one file to a new place. On the same disk macOS can make a
// "clone", which is instant and takes no space until one of the two changes.
func CopyFile(from, to string) error {
	if unix.Clonefile(from, to, unix.CLONE_NOFOLLOW) == nil {
		return nil
	}
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	info, err := in.Stat()
	if err != nil {
		return err
	}
	out, err := os.OpenFile(to, os.O_WRONLY|os.O_CREATE|os.O_EXCL, info.Mode().Perm())
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	// Close can fail too, when the disk is full. Join keeps both errors.
	return errors.Join(err, out.Close())
}

// Extract unpacks an archive into the folder dest with the tar that comes with
// macOS, which reads ZIP, 7z, RAR and tar.gz. It refuses paths that lead out of
// dest, and we refuse archives with links.
func Extract(archive, dest string) error {
	cmd := exec.Command("/usr/bin/tar", "--no-same-owner", "--no-same-permissions", "-xf", archive, "-C", dest)
	var problems strings.Builder
	cmd.Stderr = &problems
	if err := cmd.Run(); err != nil {
		return fmt.Errorf("Unsupported, encrypted or invalid archive: %s", strings.TrimSpace(problems.String()))
	}
	return filepath.WalkDir(dest, func(_ string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.IsDir() && !entry.Type().IsRegular() {
			return errors.New("Archive contains links or special files")
		}
		return nil
	})
}
