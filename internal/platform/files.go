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
)

// IsLink reports whether path itself is a link to another folder.
func IsLink(path string) bool {
	info, err := os.Lstat(path) // Stat would look at what the link points to.
	if err != nil {
		return false
	}
	// Go calls a Windows junction "irregular", and doesn't call it a folder.
	junction := info.Mode()&fs.ModeIrregular != 0 && !info.IsDir()
	return info.Mode()&fs.ModeSymlink != 0 || junction
}

// copyContents makes the file "to" with what is in the file "from".
func copyContents(from, to string) error {
	in, err := os.Open(from)
	if err != nil {
		return err
	}
	defer in.Close()
	info, err := in.Stat()
	if err != nil {
		return err
	}
	return writeNew(to, in, info.Mode().Perm())
}

// writeNew makes a file and fills it from in. The file must not exist yet.
func writeNew(path string, in io.Reader, mode fs.FileMode) error {
	out, err := os.OpenFile(path, os.O_WRONLY|os.O_CREATE|os.O_EXCL, mode)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, in)
	// Close can fail too, when the disk is full. Join keeps both errors.
	return errors.Join(err, out.Close())
}

// Extract unpacks an archive into the folder dest. It refuses paths that lead out
// of dest, and archives with links.
func Extract(archive, dest string) error {
	if err := unpack(archive, dest); err != nil {
		return fmt.Errorf("Unsupported, encrypted or invalid archive: %w", err)
	}
	return filepath.WalkDir(dest, func(_ string, entry fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if !entry.IsDir() && !entry.Type().IsRegular() {
			return errLinks
		}
		return nil
	})
}

var errLinks = errors.New("Archive contains links or special files")

// untar unpacks an archive with the tar that comes with the system. Unlike most
// other versions of tar, it also reads ZIP, 7z and RAR.
func untar(tar *exec.Cmd, archive, dest string) error {
	tar.Args = append(tar.Args, "--no-same-owner", "--no-same-permissions", "-xf", archive, "-C", dest)
	var problems strings.Builder
	tar.Stderr = &problems
	if err := tar.Run(); err != nil {
		return errors.New(strings.TrimSpace(problems.String()))
	}
	return nil
}
