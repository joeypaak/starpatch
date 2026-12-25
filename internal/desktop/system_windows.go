package desktop

import (
	_ "embed"
	"path/filepath"
	"unsafe"

	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/w32"

	"github.com/joeypaak/starpatch/internal/platform"
)

// identifier tells Windows which programs are "the same app". `wails3 dev` builds
// with another one (build/windows/Taskfile.yml), so that it also starts while the
// installed Starpatch is open.
var identifier = "sh.paak.starpatch"

//go:embed tray_windows.png
var trayIcon []byte

// setupApp sets what only Windows needs. show opens the main window.
func setupApp(o *application.Options, dirs platform.Dirs, show func()) {
	// Two Starpatches would overwrite each other's files. The second one asks the
	// first to come to the front, and ends.
	o.SingleInstance = &application.SingleInstanceOptions{
		UniqueID:               identifier,
		OnSecondInstanceLaunch: func(application.SecondInstanceData) { show() },
	}
	// Edge, which shows our page, keeps its files here.
	o.Windows.WebviewUserDataPath = filepath.Join(dirs.Data, "webview")
}

// setupMenu: a Windows app this small has no menu. Settings has an About button.
func setupMenu(*application.App, *Windows) {}

// setupWindow gives a new window the right colors until its page has loaded.
// These are the backgrounds of the Default color scheme in index.css.
func setupWindow(o *application.WebviewWindowOptions, theme string) {
	// Not SystemDefault: Wails would then change the title bar together with
	// Windows, also for people who chose light or dark in Settings.
	o.Windows.Theme = application.Light
	o.BackgroundColour = application.NewRGB(0xfb, 0xfa, 0xf7)
	if theme == "dark" || theme != "light" && w32.IsCurrentlyDarkMode() {
		o.Windows.Theme = application.Dark
		o.BackgroundColour = application.NewRGB(0x22, 0x21, 0x1f)
	}
	// Many laptops don't have room for the whole window, and its title bar would
	// be above the screen.
	if room := screenHeight(); room > 0 && room < o.Height {
		o.Height = max(room, o.MinHeight)
	}
}

// screenHeight is the height of the main screen without the taskbar, in the
// units of window sizes: at a zoom of 150%, one of those is 1.5 pixels. It is 0
// if Windows doesn't say.
func screenHeight() int {
	const normalDPI = 96 // That is a zoom of 100%.
	screen := w32.MonitorFromPoint(0, 0, w32.MONITOR_DEFAULTTOPRIMARY)
	info := w32.MONITORINFO{CbSize: uint32(unsafe.Sizeof(w32.MONITORINFO{}))}
	var dpiX, dpiY w32.UINT
	if !w32.GetMonitorInfo(screen, &info) || w32.GetDPIForMonitor(screen, w32.MDT_EFFECTIVE_DPI, &dpiX, &dpiY) != 0 || dpiY == 0 {
		return 0
	}
	return int(info.RcWork.Bottom-info.RcWork.Top) * normalDPI / int(dpiY)
}

// finishWindow: nothing to correct here.
func finishWindow(application.Window) {}

// setAppearance: the page does it with ColorTitlebar.
func setAppearance(string) {}

// colorTitlebar makes the title bar look like a part of the page. Windows 10 can
// only make it light or dark, and ignores the color.
func colorTitlebar(window application.Window, dark bool, red, green, blue uint8) {
	handle := uintptr(window.NativeWindow())
	if handle == 0 {
		return
	}
	application.InvokeAsync(func() {
		w32.SetTheme(handle, dark)
		w32.SetTitleBarColour(handle, uint32(red)|uint32(green)<<8|uint32(blue)<<16)
	})
}

// titlebarHeight: Windows draws the title bar, so the page doesn't need one.
func titlebarHeight(application.Window) float64 { return 0 }

// watchDrags: here the page notices it by itself (useFileDrag.ts).
func watchDrags(*application.WebviewWindow, func(), func()) {}

// setTrayIcon: a click opens the window, and a right-click the menu.
func setTrayIcon(icon *application.SystemTray, show func()) {
	icon.SetIcon(trayIcon)
	icon.SetTooltip("Starpatch")
	icon.OnClick(show)
}
