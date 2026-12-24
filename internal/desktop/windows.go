package desktop

import (
	"context"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"
)

// Windows is the part of Go that the frontend calls for things about windows.
// What a page can do to its own window (close, minimize, show) is in Wails'
// JavaScript runtime already.
type Windows struct {
	wails *application.App
}

// OpenAbout opens the About window, or brings it to the front. A new one starts
// hidden: the page shows it when the right colors are in place.
func (w *Windows) OpenAbout() {
	if about, ok := w.wails.Window.GetByName("about"); ok {
		if about.IsVisible() {
			about.Focus()
		}
		return
	}
	about := w.wails.Window.NewWithOptions(application.WebviewWindowOptions{
		Name:                "about",
		Title:               "About Starpatch",
		Width:               360,
		Height:              380,
		Hidden:              true,
		DisableResize:       true,
		MinimiseButtonState: application.ButtonDisabled,
		MaximiseButtonState: application.ButtonDisabled,
		Mac:                 application.MacWindow{TitleBar: application.MacTitleBarHidden},
		URL:                 "/?window=about",
	})
	about.OnWindowEvent(events.Common.WindowRuntimeReady, func(*application.WindowEvent) {
		finishWindow(about.NativeWindow())
	})
}

// TitlebarHeight returns how high the page's own title bar has to be, so that its
// text is level with the window's red, yellow and green buttons.
//
// Go note: Wails fills in ctx, the frontend calls this without arguments.
func (w *Windows) TitlebarHeight(ctx context.Context) float64 {
	if window, ok := ctx.Value(application.WindowKey).(application.Window); ok {
		if height := titlebarHeight(window.NativeWindow()); height > 0 {
			return height
		}
	}
	return 28
}
