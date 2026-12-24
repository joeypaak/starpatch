package platform

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const (
	latestRelease  = "https://api.github.com/repos/Pathoschild/SMAPI/releases/latest"
	downloadPrefix = "https://github.com/Pathoschild/SMAPI/releases/download/"
)

// Progress is one step of an installation. Percent is nil for the lines that
// SMAPI's own installer writes.
type Progress struct {
	Message string `json:"message"`
	Percent *int   `json:"percent"`
}

// InstallSMAPI downloads the newest SMAPI, installs it into the game folder and
// returns its version. It calls report for every step.
func InstallSMAPI(game string, report func(Progress)) (string, error) {
	return installSMAPI(game, report, download)
}

// installSMAPI gets its download function from outside, so that the test can run
// without the internet.
func installSMAPI(game string, report func(Progress), download func(url, dest string) error) (string, error) {
	step := func(percent int, message string) { report(Progress{Message: message, Percent: &percent}) }

	tmp, err := os.MkdirTemp("", "starpatch-smapi-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(tmp)

	step(5, "Checking the latest SMAPI release…")
	releaseFile := filepath.Join(tmp, "release.json")
	if err := download(latestRelease, releaseFile); err != nil {
		return "", err
	}
	version, url, err := readRelease(releaseFile)
	if err != nil {
		return "", err
	}

	step(15, fmt.Sprintf("Downloading SMAPI %s…", version))
	archive := filepath.Join(tmp, "installer.zip")
	if err := download(url, archive); err != nil {
		return "", err
	}

	step(75, "Extracting installer…")
	folder := filepath.Join(tmp, "release")
	if err := os.Mkdir(folder, 0o755); err != nil {
		return "", err
	}
	if err := Extract(archive, folder); err != nil {
		return "", err
	}
	installer, err := findInstaller(folder)
	if err != nil {
		return "", err
	}
	if err := os.Chmod(installer, 0o755); err != nil {
		return "", err
	}

	step(85, "Installing SMAPI…")
	err = runInstaller(installer, game, func(line string) { report(Progress{Message: line}) })
	if err != nil || fileIn(game, smapiBinary) == nil {
		return "", errors.New("SMAPI installation failed")
	}
	step(100, "SMAPI installed")
	return version, nil
}

// readRelease finds the version and the installer in GitHub's answer.
func readRelease(path string) (version, url string, err error) {
	data, err := os.ReadFile(path)
	if err != nil {
		return "", "", err
	}
	var release struct {
		TagName string `json:"tag_name"`
		Assets  []struct {
			Name string `json:"name"`
			URL  string `json:"browser_download_url"`
		} `json:"assets"`
	}
	if err := json.Unmarshal(data, &release); err != nil {
		return "", "", err
	}
	if release.TagName == "" {
		return "", "", errors.New("Missing release version")
	}
	for _, asset := range release.Assets {
		name := strings.ToLower(asset.Name)
		if !strings.Contains(name, "installer") || !strings.HasSuffix(name, ".zip") {
			continue
		}
		if !strings.HasPrefix(asset.URL, downloadPrefix) {
			return "", "", errors.New("Unexpected installer URL")
		}
		return release.TagName, asset.URL, nil
	}
	return "", "", errors.New("Missing SMAPI installer archive")
}

func findInstaller(folder string) (string, error) {
	var found string
	err := filepath.WalkDir(folder, func(path string, _ fs.DirEntry, err error) error {
		if err != nil {
			return err
		}
		if strings.HasSuffix(path, "/internal/macOS/SMAPI.Installer") {
			found = path
			return filepath.SkipAll
		}
		return nil
	})
	if err == nil && found == "" {
		err = errors.New("Missing macOS installer")
	}
	return found, err
}

// runInstaller runs SMAPI's installer without questions and passes on each line
// that it writes.
func runInstaller(installer, game string, line func(string)) error {
	cmd := exec.Command(installer, "--install", "--no-prompt", "--game-path", game)
	cmd.Dir = filepath.Dir(installer)
	cmd.Stderr = os.Stderr
	output, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	lines := bufio.NewScanner(output)
	for lines.Scan() {
		line(lines.Text())
	}
	// If a line was too long for the Scanner, keep reading: the installer would
	// wait forever for someone to take its output.
	io.Copy(io.Discard, output)
	return cmd.Wait()
}

var client = &http.Client{
	Timeout: 2 * time.Minute,
	CheckRedirect: func(req *http.Request, via []*http.Request) error {
		if req.URL.Scheme != "https" {
			return errors.New("redirected to an address without https")
		}
		if len(via) >= 10 {
			return errors.New("too many redirects")
		}
		return nil
	},
}

func download(url, dest string) error {
	if err := fetch(url, dest); err != nil {
		return fmt.Errorf("SMAPI download failed: %w", err)
	}
	return nil
}

func fetch(url, dest string) error {
	req, err := http.NewRequest(http.MethodGet, url, nil)
	if err != nil {
		return err
	}
	req.Header.Set("User-Agent", "Starpatch") // GitHub refuses requests without one.
	res, err := client.Do(req)
	if err != nil {
		return err
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		return fmt.Errorf("the server answered %s", res.Status)
	}
	out, err := os.Create(dest)
	if err != nil {
		return err
	}
	_, err = io.Copy(out, res.Body)
	return errors.Join(err, out.Close())
}
