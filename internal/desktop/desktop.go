// Package desktop is Starpatch as an app on your Mac: its windows, menus and the
// menu bar icon. It connects the Go Service (internal/app) to the web frontend
// through Wails.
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

	// The Service needs the Wails app (for events and dialogs) and Wails needs the
	// Service (to offer its methods). We break the circle by filling in wails and
	// tray afterwards: the functions below are only called once the app runs.
	var wails *application.App
	var tray *tray
	emit := func(eventType string, payload any) {
		wails.Event.Emit("starpatch:event", Event{Type: eventType, Payload: payload})
	}
	service := app.New(home, app.Host{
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

	wails = application.New(application.Options{
		Name:        "Starpatch",
		Description: "Mod manager for Stardew Valley",
		Services: []application.Service{
			application.NewService(service),
			application.NewService(windows),
		},
		Assets: application.AssetOptions{Handler: application.AssetFileServerFS(frontend)},
	})
	windows.wails = wails
	wails.Menu.Set(appMenu(wails, windows))

	main := wails.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:           "main",
		Title:          "Starpatch",
		Width:          620,
		Height:         740,
		MinWidth:       480,
		MinHeight:      580,
		EnableFileDrop: true,
		Mac:            application.MacWindow{TitleBar: application.MacTitleBarHidden},
		URL:            "/",
	})
	main.OnWindowEvent(events.Common.WindowRuntimeReady, func(*application.WindowEvent) {
		finishWindow(main.NativeWindow())
	})
	// Without the main window there is nothing left to do, even if About is open.
	main.OnWindowEvent(events.Common.WindowClosing, func(*application.WindowEvent) { wails.Quit() })

	// Only macOS knows the full paths of dropped files, so the frontend imports
	// those and not the files that its own drop event has.
	none := struct{}{} // An empty payload: {} in JSON.
	main.OnWindowEvent(events.Mac.WindowFileDraggingEntered, func(*application.WindowEvent) { emit("files_entered", none) })
	main.OnWindowEvent(events.Mac.WindowFileDraggingExited, func(*application.WindowEvent) { emit("files_left", none) })
	main.OnWindowEvent(events.Common.WindowFilesDropped, func(e *application.WindowEvent) {
		emit("files_dropped", map[string][]string{"paths": e.Context().DroppedFiles()})
	})

	tray = newTray(wails, main, func() { emit("launch_requested", none) })
	// If the settings can't be read, the main window says so.
	if settings, err := store.New(platform.DirsFor(home).Data).Settings(); err == nil {
		setAppearance(settings.Theme)
		tray.setVisible(settings.ShowInMenuBar)
	}
	return wails.Run()
}

// appMenu is the menu at the top of the screen. It is Wails' own, without the
// developer items and with our About window.
func appMenu(wails *application.App, windows *Windows) *application.Menu {
	menu := wails.Menu.New()
	own := menu.AddSubmenu("Starpatch")
	own.Add("About Starpatch").OnClick(func(*application.Context) { windows.OpenAbout() })
	own.AddSeparator()
	own.AddRole(application.ServicesMenu)
	own.AddSeparator()
	own.AddRole(application.Hide)
	own.AddRole(application.HideOthers)
	own.AddRole(application.UnHide)
	own.AddSeparator()
	own.AddRole(application.Quit)
	menu.AddRole(application.FileMenu)
	menu.AddRole(application.EditMenu) // Without it, Cmd+C and Cmd+V don't work.
	menu.AddRole(application.WindowMenu)
	return menu
}
