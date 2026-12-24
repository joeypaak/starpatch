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

import "unsafe"

// Go note: the comment above `import "C"` is Objective-C. cgo compiles it and
// lets Go call it as C.setAppearance and so on.

// setAppearance makes the title bars, menus and dialogs light or dark. The page
// follows, because "system" in CSS means what the app says.
func setAppearance(theme string) {
	C.setAppearance(map[string]C.int{"light": 1, "dark": 2}[theme]) // Others are 0.
}

// finishWindow corrects two details of a new window that Wails has no option for.
func finishWindow(window unsafe.Pointer) {
	if window != nil {
		C.finishWindow(window)
	}
}

func titlebarHeight(window unsafe.Pointer) float64 {
	if window == nil {
		return 0
	}
	return float64(C.titlebarHeight(window))
}
