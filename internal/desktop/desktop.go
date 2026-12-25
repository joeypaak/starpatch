// Package desktop is Starpatch as an app on your computer: its windows, menus and
// the icon in the menu bar or taskbar. It connects the Go Service (internal/app)
// to the web frontend through Wails.
//
// system_darwin.go and system_windows.go have what is different on each system.
package desktop

import (
	"io/fs"
	"os"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/joeypaak/starpatch/internal/app"
	"github.com/joeypaak/starpatch/internal/platform"
	"github.com/joeypaak/starpatch/internal/store"
)

// Event is what the frontend gets as "starpatch:event".
type Event struct {
	Type    string `json:"type"`
	Payload any    `json:"payload"`
}

// Run opens the main window and returns when the user quits. frontend holds the
// files of the built web UI.
func Run(frontend fs.FS) error {
	home, err := os.UserHomeDir()
	if err != nil {
		return err
	}
	dirs := platform.DirsFor(home)
	// If the settings can't be read, the main window says so.
	settings, settingsErr := store.New(dirs.Data).Settings()

	// The Service needs the Wails app (for events and dialogs) and Wails needs the
	// Service (to offer its methods). We break the circle by filling in wails and
	// tray afterwards: the functions below are only called once the app runs.
	var wails *application.App
	var tray *tray
	emit := func(eventType string, payload any) {
		wails.Event.Emit("starpatch:event", Event{Type: eventType, Payload: payload})
	}
	service := app.New(dirs, app.Host{
		Emit: emit,
		PickFolder: func() (string, error) {
			return wails.Dialog.OpenFile().CanChooseFiles(false).CanChooseDirectories(true).
				PromptForSingleSelection()
		},
		PickArchives: func() ([]string, error) {
			return wails.Dialog.OpenFile().CanChooseFiles(true).
				AddFilter("Mod archives", "*.zip;*.7z;*.rar;*.gz;*.tgz").
				PromptForMultipleSelection()
		},
		SettingsChanged: func(settings store.Settings) {
			setAppearance(settings.Theme)
			tray.setVisible(settings.ShowInMenuBar)
			emit("settings_updated", settings)
		},
		StateChanged: func(state app.AppState) { tray.update(state) },
	})
	windows := &Windows{}

	var main *application.WebviewWindow
	show := func() {
		if main != nil {
			main.Show()
			main.UnMinimise()
			main.Focus()
		}
	}
	options := application.Options{
		Name:        "Starpatch",
		Description: "Mod manager for Stardew Valley",
		Services: []application.Service{
			application.NewService(service),
			application.NewService(windows),
		},
		Assets: application.AssetOptions{Handler: application.AssetFileServerFS(frontend)},
	}
	setupApp(&options, dirs, show)
	wails = application.New(options)
	windows.wails = wails
	setupMenu(wails, windows)

	window := application.WebviewWindowOptions{
		Name:           "main",
		Title:          "Starpatch",
		Width:          620,
		Height:         740,
		MinWidth:       480,
		MinHeight:      580,
		EnableFileDrop: true,
		URL:            "/",
	}
	setupWindow(&window, settings.Theme)
	main = wails.Window.NewWithOptions(window)
	main.OnWindowEvent(events.Common.WindowRuntimeReady, func(*application.WindowEvent) {
		finishWindow(main)
	})
	// Without the main window there is nothing left to do, even if About is open.
	main.OnWindowEvent(events.Common.WindowClosing, func(*application.WindowEvent) { wails.Quit() })

	// Only the system knows the full paths of dropped files, so the frontend
	// imports those and not the files that its own drop event has.
	none := struct{}{} // An empty payload: {} in JSON.
	watchDrags(main, func() { emit("files_entered", none) }, func() { emit("files_left", none) })
	main.OnWindowEvent(events.Common.WindowFilesDropped, func(e *application.WindowEvent) {
		emit("files_dropped", map[string][]string{"paths": e.Context().DroppedFiles()})
	})

	tray = newTray(wails, show, func() { emit("launch_requested", none) })
	if settingsErr == nil {
		setAppearance(settings.Theme)
		tray.setVisible(settings.ShowInMenuBar)
	}
	return wails.Run()
}
