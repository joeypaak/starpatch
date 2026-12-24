package desktop

import (
	"sync"

	"github.com/wailsapp/wails/v3/pkg/application"

	"github.com/joeypaak/starpatch/internal/app"
)

// tray is the icon in the menu bar or the corner of the taskbar, for those who
// turned it on in Settings.
type tray struct {
	wails *application.App
	menu  *application.Menu
	play  *application.MenuItem
	show  func() // Opens the main window.

	mu   sync.Mutex
	icon *application.SystemTray // nil while it is off.
}

func newTray(wails *application.App, show, launch func()) *tray {
	t := &tray{wails: wails, menu: wails.Menu.New(), show: show}
	t.menu.Add("Open Starpatch").OnClick(func(*application.Context) { show() })
	// The frontend launches the game, so that it can show what goes wrong.
	t.play = t.menu.Add("Play active profile").OnClick(func(*application.Context) { launch() })
	t.menu.Add("Quit Starpatch").OnClick(func(*application.Context) { wails.Quit() })
	return t
}

// setVisible adds or removes the icon. We don't use Wails' Hide: macOS remembers
// a hidden icon, and would hide it again the next time the app starts.
func (t *tray) setVisible(visible bool) {
	t.mu.Lock()
	defer t.mu.Unlock()
	switch {
	case visible && t.icon == nil:
		t.icon = t.wails.SystemTray.New()
		setTrayIcon(t.icon, t.show)
		t.icon.SetMenu(t.menu)
	case !visible && t.icon != nil:
		t.icon.Destroy()
		t.icon = nil
	}
}

// update makes the Play item match what the main window shows.
func (t *tray) update(state app.AppState) {
	label := "Stardew Valley Running…"
	if !state.GameState.Running {
		label = "Play active profile"
		for _, p := range state.Profiles {
			if p.ID == state.ActiveProfileID {
				label = "Play " + p.Name
			}
		}
	}
	t.play.SetLabel(label)
	t.play.SetEnabled(!state.GameState.Running)
}
