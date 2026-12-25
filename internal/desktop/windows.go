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
	window := application.WebviewWindowOptions{
		Name:                "about",
		Title:               "About Starpatch",
		Width:               360,
		Height:              380,
		Hidden:              true,
		DisableResize:       true,
		MinimiseButtonState: application.ButtonDisabled,
		MaximiseButtonState: application.ButtonDisabled,
		URL:                 "/?window=about",
	}
	setupWindow(&window, "system") // Hidden until its page has set the colors.
	about := w.wails.Window.NewWithOptions(window)
	about.OnWindowEvent(events.Common.WindowRuntimeReady, func(*application.WindowEvent) {
		finishWindow(about)
	})
}

// TitlebarHeight returns how high the title bar is that the page has to draw, or
// 0 if the system draws one.
//
// Go note: Wails fills in ctx, the frontend calls this without arguments.
func (w *Windows) TitlebarHeight(ctx context.Context) float64 {
	if window, ok := ctx.Value(application.WindowKey).(application.Window); ok {
		return titlebarHeight(window)
	}
	return 0
}

// ColorTitlebar gives the title bar that Windows draws the colors of the page:
// dark or light buttons, and this background. On macOS it does nothing.
func (w *Windows) ColorTitlebar(ctx context.Context, dark bool, red, green, blue uint8) {
	if window, ok := ctx.Value(application.WindowKey).(application.Window); ok {
		colorTitlebar(window, dark, red, green, blue)
	}
}
