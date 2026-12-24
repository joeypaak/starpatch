package platform

import (
	"archive/zip"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"unicode/utf8"
)

// unzip unpacks a ZIP file into the folder dest. Only Windows needs it: the tar
// that comes with Windows can't write every letter in a file name.
//
// decode reads names that are not UTF-8. Older programs wrote those in the
// letters of the computer they ran on.
func unzip(archive, dest string, decode func(string) string) error {
	reader, err := zip.OpenReader(archive)
	if err != nil {
		return err
	}
	defer reader.Close()
	for _, file := range reader.File {
		name := file.Name
		if !utf8.ValidString(name) {
			name = decode(name)
		}
		// ZIP files should have "/" in their paths, but some programs write "\".
		name = strings.ReplaceAll(name, `\`, "/")
		if !filepath.IsLocal(name) {
			return fmt.Errorf("bad path in the archive: %q", name)
		}
		target := filepath.Join(dest, name)
		if strings.HasSuffix(name, "/") {
			if err := os.MkdirAll(target, 0o755); err != nil {
				return err
			}
			continue
		}
		if !file.Mode().IsRegular() {
			return errLinks
		}
		if err := unzipFile(file, target); err != nil {
			return err
		}
	}
	return nil
}

func unzipFile(file *zip.File, target string) error {
	if file.Flags&1 != 0 {
		return errors.New("it needs a password")
	}
	// Not every archive lists its folders.
	if err := os.MkdirAll(filepath.Dir(target), 0o755); err != nil {
		return err
	}
	in, err := file.Open()
	if err != nil {
		return err
	}
	defer in.Close()
	return writeNew(target, in, 0o644)
}
