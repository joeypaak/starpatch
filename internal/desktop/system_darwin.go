package desktop

/*
#cgo CFLAGS: -x objective-c
#cgo LDFLAGS: -framework Cocoa
#import <Cocoa/Cocoa.h>

// macOS only lets the main thread touch windows, so these functions hand their
// work over to it.

// theme: 0 follows the system, 1 is light, 2 is dark.
static void setAppearance(int theme) {
	dispatch_async(dispatch_get_main_queue(), ^{
		NSAppearanceName name = theme == 1 ? NSAppearanceNameAqua : NSAppearanceNameDarkAqua;
		NSApp.appearance = theme == 0 ? nil : [NSAppearance appearanceNamed:name];
	});
}

static void finishWindow(void *window) {
	NSWindow *w = (NSWindow *)window;
	dispatch_async(dispatch_get_main_queue(), ^{
		// What you see behind the page while the window grows. It follows the theme.
		w.backgroundColor = NSColor.windowBackgroundColor;
		// Wails makes the page 1px larger than the window, which cuts off two edges.
		for (NSView *view in w.contentView.subviews) {
			view.frame = w.contentView.bounds;
		}
	});
}

// Twice the distance from the top of the window to the middle of its red button,
// or 0 if there is no button where we expect it.
static double titlebarHeight(void *window) {
	__block double height = 0;
	void (^measure)(void) = ^{
		NSWindow *w = (NSWindow *)window;
		NSButton *button = [w standardWindowButton:NSWindowCloseButton];
		if (button == nil) return;
		NSRect frame = [button convertRect:button.bounds toView:nil];
		double middle = w.frame.size.height - NSMidY(frame);
		if (middle >= 10 && middle <= 32) height = 2 * middle;
	};
	if (NSThread.isMainThread) measure();
	else dispatch_sync(dispatch_get_main_queue(), measure);
	return height;
}
*/
import "C"

import (
	"github.com/wailsapp/wails/v3/pkg/application"
	"github.com/wailsapp/wails/v3/pkg/events"

	"github.com/joeypaak/starpatch/internal/platform"
)

// Go note: the comment above `import "C"` is Objective-C. cgo compiles it and
// lets Go call it as C.setAppearance and so on.

// setupApp: macOS needs no other options. It never starts an app twice.
func setupApp(*application.Options, platform.Dirs, func()) {}

// setupMenu makes the menu at the top of the screen. It is Wails' own, without
// the developer items and with our About window.
func setupMenu(wails *application.App, windows *Windows) {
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
	wails.Menu.Set(menu)
}

// setupWindow hides the title bar, but not its three buttons. The page draws its
// own title around them.
func setupWindow(o *application.WebviewWindowOptions, _ string) {
	o.Mac.TitleBar = application.MacTitleBarHidden
}

// finishWindow corrects two details of a new window that Wails has no option for.
func finishWindow(window application.Window) {
	if native := window.NativeWindow(); native != nil {
		C.finishWindow(native)
	}
}

// setAppearance makes the title bars, menus and dialogs light or dark. The page
// follows, because "system" in CSS means what the app says.
func setAppearance(theme string) {
	C.setAppearance(map[string]C.int{"light": 1, "dark": 2}[theme]) // Others are 0.
}

// colorTitlebar: setAppearance does it for the whole app.
func colorTitlebar(application.Window, bool, uint8, uint8, uint8) {}

// titlebarHeight says how high the page's own title bar has to be, so that its
// text is level with the window's red, yellow and green buttons.
func titlebarHeight(window application.Window) float64 {
	if native := window.NativeWindow(); native != nil {
		if height := float64(C.titlebarHeight(native)); height > 0 {
			return height
		}
	}
	return 28
}

// watchDrags tells when files are dragged over the window. The page doesn't
// notice it by itself on macOS.
func watchDrags(window *application.WebviewWindow, entered, left func()) {
	window.OnWindowEvent(events.Mac.WindowFileDraggingEntered, func(*application.WindowEvent) { entered() })
	window.OnWindowEvent(events.Mac.WindowFileDraggingExited, func(*application.WindowEvent) { left() })
}

// setTrayIcon: in the menu bar, a letter looks like an icon and has the right
// color by itself. A click opens the menu.
func setTrayIcon(icon *application.SystemTray, _ func()) { icon.SetLabel("✦") }
