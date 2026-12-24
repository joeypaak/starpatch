package platform

import (
	"regexp"
	"strings"
)

var steamLibrary = regexp.MustCompile(`(?m)^\s*"path"\s+"(.*)"\s*$`)

// steamLibraries reads the folders in which Steam keeps games from its file
// libraryfolders.vdf. It has a line like this for every disk with games:
//
//	"path"		"D:\\Games\\Steam"
func steamLibraries(vdf string) []string {
	var folders []string
	for _, match := range steamLibrary.FindAllStringSubmatch(vdf, -1) {
		folders = append(folders, strings.ReplaceAll(match[1], `\\`, `\`))
	}
	return folders
}
