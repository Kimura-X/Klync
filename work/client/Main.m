#import <Cocoa/Cocoa.h>
#import <fcntl.h>
#import <sys/stat.h>
#import <unistd.h>
#import <WebKit/WebKit.h>
#import "BackupFlow.h"
#import "AppUpdates.h"
#import "WorkspaceFile.h"
#import "PNGExport.h"
#import "PythonRuntime.h"
@import UniformTypeIdentifiers;
@import UserNotifications;
static NSString *const PriceAlertPreference = @"KlyncPriceNotifications";

// Check the envelope here and the complete, bounded set of fields in the shared editor.
static NSString *ThemeDocumentSuffix(NSData *data) {
    if (!data.length || data.length > 16384) return nil;
    NSDictionary *root = [NSJSONSerialization JSONObjectWithData:data options:0 error:nil];
    if (![root isKindOfClass:NSDictionary.class] || ![root[@"name"] isKindOfClass:NSString.class] ||
        ![@[@1,@2] containsObject:root[@"schemaVersion"]]) return nil;
    NSString *kind = root[@"kind"];
    BOOL v2 = [root[@"schemaVersion"] isEqual:@2];
    if (kind && (v2 || ![@[@"style",@"palette"] containsObject:kind])) return nil;
    NSMutableSet *keys = [NSMutableSet setWithArray:@[@"schemaVersion",@"name",@"kind"]];
    if (![kind isEqual:@"style"]) {
        if (![@[@"light",@"dark",@"black",@"nord"] containsObject:root[@"base"]] ||
            ![root[@"colors"] isKindOfClass:NSDictionary.class]) return nil;
        [keys addObjectsFromArray:@[@"base",@"colors"]];
    }
    if (v2 || [kind isEqual:@"style"]) {
        if (![@[@"classic",@"minimal",@"terminal",@"glass",@"card"] containsObject:root[@"style"]]) return nil;
        [keys addObjectsFromArray:@[@"style",@"appearance",@"components",@"animation"]];
    }
    if (![[NSSet setWithArray:root.allKeys] isSubsetOfSet:keys]) return nil;
    if ([kind isEqual:@"style"]) return @".klync-style.json";
    if ([kind isEqual:@"palette"]) return @".klync-palette.json";
    return @".klync-theme.json";
}

@interface KlyncWebView : WKWebView
@end
@implementation KlyncWebView
- (BOOL)acceptsFirstMouse:(NSEvent *)event { return YES; }
@end

// A resizable utility panel, never a full-screen or zoom target.
@interface KlyncPaperPanel : NSPanel
@end
@implementation KlyncPaperPanel
- (void)toggleFullScreen:(id)sender {}
- (void)zoom:(id)sender {}
@end

@interface MarketApp : NSObject <NSApplicationDelegate, NSWindowDelegate, WKScriptMessageHandler, WKScriptMessageHandlerWithReply, WKNavigationDelegate, WKUIDelegate, UNUserNotificationCenterDelegate>
@property(nonatomic,strong) NSWindow *window;
@property(nonatomic,strong) WKWebView *web;
@property(nonatomic,strong) NSWindow *paperWindow;
@property(nonatomic,strong) WKWebView *paperWeb;
@property(nonatomic) BOOL paperYielded;
@property(nonatomic,strong) NSURL *entry;
@property(nonatomic,strong) NSURL *menubarEntry;
@property(nonatomic,strong) NSStatusItem *statusItem;
@property(nonatomic,strong) NSPopover *popover;
@property(nonatomic,strong) NSVisualEffectView *popoverFx;
@property(nonatomic,strong) WKWebView *menubarWeb;
@property(nonatomic,copy) NSString *lastMenubarJSON;
@property(nonatomic) BOOL menuBarEnabled;
@property(nonatomic) BOOL maskPriceAlerts;
@property(nonatomic) NSInteger idlePolicy;
@property(nonatomic) BOOL menuBarShowPrice;
@property(nonatomic) BOOL popoverPinned;
@property(nonatomic) BOOL menubarLoaded;
@property(nonatomic,strong) NSOperationQueue *queries;
@property(nonatomic,strong) NSMutableSet<NSTask *> *running;
@property(nonatomic,strong) NSTask *daemonTask;
@property(nonatomic,strong) NSPipe *daemonIn;
@property(nonatomic,strong) NSPipe *daemonOut;
@property(nonatomic,strong) NSMutableData *daemonBuf;
@property(nonatomic,strong) NSMutableDictionary<NSNumber *, void (^)(id, NSString *)> *pendingReplies;
@property(nonatomic,strong) NSObject *daemonLock;
@property(nonatomic,strong) dispatch_group_t pythonReady;
@property(nonatomic,copy) NSString *pythonPath;
@property(nonatomic) long long daemonSeq;
@property(nonatomic,strong) id keyMonitor;
@property(nonatomic) BOOL stopping;
@property(nonatomic,strong) AppUpdates *updates;
@property(nonatomic,strong) NSMenuItem *updateItem;
@property(nonatomic,strong) WorkspaceFile *workspaceFile;
@property(nonatomic) BOOL workspaceWriteFailed;
@property(nonatomic) BOOL backupOpen;
@property(nonatomic) BOOL restoring;
@property(nonatomic,strong) WKNavigation *restoredNavigation;
@end

@implementation MarketApp
- (void)setUpMenus {
    NSMenu *bar = [NSMenu new];
    NSMenuItem *application = [bar addItemWithTitle:@"Klync" action:nil keyEquivalent:@""];
    application.submenu = [[NSMenu alloc] initWithTitle:@"Klync"];
    [application.submenu addItemWithTitle:@"关于 Klync" action:@selector(orderFrontStandardAboutPanel:) keyEquivalent:@""];
    self.updateItem = [application.submenu addItemWithTitle:@"检查更新…" action:@selector(checkUpdates:) keyEquivalent:@""];
    self.updateItem.target = self;
    [application.submenu addItem:[NSMenuItem separatorItem]];
    [application.submenu addItemWithTitle:@"设置…" action:@selector(openSettings:) keyEquivalent:@","].target = self;
    [application.submenu addItem:[NSMenuItem separatorItem]];
    [application.submenu addItemWithTitle:@"退出 Klync" action:@selector(terminate:) keyEquivalent:@"q"];
    NSMenuItem *edit = [bar addItemWithTitle:@"编辑" action:nil keyEquivalent:@""];
    edit.submenu = [[NSMenu alloc] initWithTitle:@"编辑"];
    [edit.submenu addItemWithTitle:@"全选" action:@selector(selectAll:) keyEquivalent:@"a"];
    [edit.submenu addItemWithTitle:@"剪切" action:@selector(cut:) keyEquivalent:@"x"];
    [edit.submenu addItemWithTitle:@"复制" action:@selector(copy:) keyEquivalent:@"c"];
    [edit.submenu addItemWithTitle:@"粘贴" action:@selector(paste:) keyEquivalent:@"v"];
    NSMenuItem *view = [bar addItemWithTitle:@"显示" action:nil keyEquivalent:@""];
    view.submenu = [[NSMenu alloc] initWithTitle:@"显示"];
    [view.submenu addItemWithTitle:@"重新加载行情" action:@selector(reloadMarket:) keyEquivalent:@"r"].target = self;
    [view.submenu addItem:[NSMenuItem separatorItem]];
    NSMenuItem *fullScreen = [view.submenu addItemWithTitle:@"进入/退出全屏" action:@selector(toggleFullScreen:) keyEquivalent:@"f"];
    fullScreen.keyEquivalentModifierMask = NSEventModifierFlagControl | NSEventModifierFlagCommand;
    [view.submenu addItemWithTitle:@"最小化" action:@selector(performMiniaturize:) keyEquivalent:@"m"];
    NSApp.mainMenu = bar;
}
- (void)applyTheme:(id)theme {
    NSString *mode = [theme isKindOfClass:NSString.class] ? (NSString *)theme : @"light";
    BOOL isLight = [mode isEqualToString:@"light"];
    BOOL isDark = !isLight;
    // 窗口背景精确匹配 4 款主题的顶栏底色，配合透明无分割线标题栏消除上下割裂。
    NSDictionary<NSString *, NSArray<NSNumber *> *> *barPalette = @{
        @"light": @[@248, @250, @253],
        @"dark":  @[@14,  @19,  @30],
        @"black": @[@0,   @0,   @0],
        @"nord":  @[@21,  @27,  @38],
    };
    NSDictionary<NSString *, NSArray<NSNumber *> *> *pagePalette = @{
        @"light": @[@255, @255, @255],
        @"dark":  @[@11,  @15,  @23],
        @"black": @[@13,  @16,  @22],
        @"nord":  @[@27,  @34,  @48],
    };
    NSArray<NSNumber *> *b = barPalette[mode] ?: barPalette[@"light"];
    NSArray<NSNumber *> *p = pagePalette[mode] ?: pagePalette[@"light"];
    NSColor *barBg = [NSColor colorWithSRGBRed:b[0].doubleValue/255.0 green:b[1].doubleValue/255.0 blue:b[2].doubleValue/255.0 alpha:1.0];
    NSColor *pageBg = [NSColor colorWithSRGBRed:p[0].doubleValue/255.0 green:p[1].doubleValue/255.0 blue:p[2].doubleValue/255.0 alpha:1.0];
    self.window.appearance = [NSAppearance appearanceNamed:isDark ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
    self.window.backgroundColor = barBg;
    self.web.underPageBackgroundColor = pageBg;
    self.paperWindow.appearance = self.window.appearance;
    self.paperWindow.backgroundColor = barBg;
    self.paperWeb.underPageBackgroundColor = pageBg;
    if (self.popover) {
        self.popover.appearance = [NSAppearance appearanceNamed:isDark ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
    }
    if (self.popoverFx) {
        self.popoverFx.material = isDark ? NSVisualEffectMaterialHUDWindow : NSVisualEffectMaterialSheet;
    }
}
- (NSImage *)menuBarTemplateIcon {
    NSImage *img = [NSImage imageWithSize:NSMakeSize(18, 18) flipped:YES drawingHandler:^BOOL(NSRect dstRect) {
        [[NSColor blackColor] setFill];
        [[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(1.5, 1.5, 15.0, 15.0) xRadius:3.4 yRadius:3.4] fill];
        NSGraphicsContext.currentContext.compositingOperation = NSCompositingOperationDestinationOut;
        // K1-F 通顶影线 + 实体蜡烛 + 45° K 翼负空间雕刻
        [[NSBezierPath bezierPathWithRect:NSMakeRect(5.2, 1.0, 1.1, 16.0)] fill];
        [[NSBezierPath bezierPathWithRoundedRect:NSMakeRect(4.4, 5.2, 2.7, 7.6) xRadius:0.6 yRadius:0.6] fill];
        NSBezierPath *k = [NSBezierPath bezierPath];
        [k moveToPoint:NSMakePoint(7.9, 9.0)];
        [k lineToPoint:NSMakePoint(11.7, 5.2)];
        [k lineToPoint:NSMakePoint(14.1, 5.2)];
        [k lineToPoint:NSMakePoint(10.3, 9.0)];
        [k lineToPoint:NSMakePoint(14.1, 12.8)];
        [k lineToPoint:NSMakePoint(11.7, 12.8)];
        [k closePath];
        [k fill];
        return YES;
    }];
    img.template = YES;
    return img;
}
- (void)ensureMenuBarPopover {
    if (self.popover) return;
    WKWebViewConfiguration *cfg = [WKWebViewConfiguration new];
    cfg.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    [cfg.userContentController addScriptMessageHandler:self contentWorld:WKContentWorld.pageWorld name:@"menubar"];
    self.menubarWeb = [[KlyncWebView alloc] initWithFrame:NSMakeRect(0, 0, 360, 520) configuration:cfg];
    self.menubarWeb.navigationDelegate = self;
    [self.menubarWeb setValue:@NO forKey:@"drawsBackground"];
    self.menubarWeb.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;

    NSVisualEffectView *fx = [[NSVisualEffectView alloc] initWithFrame:NSMakeRect(0, 0, 360, 520)];
    BOOL curDark = self.window.appearance.name == NSAppearanceNameDarkAqua || [self.window.appearance.name isEqualToString:NSAppearanceNameDarkAqua];
    fx.material = curDark ? NSVisualEffectMaterialHUDWindow : NSVisualEffectMaterialSheet;
    fx.blendingMode = NSVisualEffectBlendingModeBehindWindow;
    fx.state = NSVisualEffectStateActive;
    [fx addSubview:self.menubarWeb];
    self.popoverFx = fx;

    NSViewController *vc = [NSViewController new];
    vc.view = fx;
    self.popover = [NSPopover new];
    self.popover.contentViewController = vc;
    self.popover.contentSize = NSMakeSize(360, 520);
    self.popover.behavior = self.popoverPinned ? NSPopoverBehaviorApplicationDefined : NSPopoverBehaviorTransient;
    self.popover.animates = YES;
    self.popover.appearance = self.window.appearance;
    [self.menubarWeb loadFileURL:self.menubarEntry allowingReadAccessToURL:self.menubarEntry.URLByDeletingLastPathComponent];
}
- (void)applyMenuBarEnabled:(BOOL)enabled {
    self.menuBarEnabled = enabled;
    if (enabled) {
        if (!self.statusItem) {
            self.statusItem = [[NSStatusBar systemStatusBar] statusItemWithLength:NSVariableStatusItemLength];
            self.statusItem.button.image = [self menuBarTemplateIcon];
            self.statusItem.button.imagePosition = NSImageLeading;
            self.statusItem.button.font = [NSFont monospacedDigitSystemFontOfSize:12 weight:NSFontWeightMedium];
            self.statusItem.button.toolTip = @"Klync · 实时自选行情";
            self.statusItem.button.target = self;
            self.statusItem.button.action = @selector(toggleMenuBarPopover:);
        }
        [self ensureMenuBarPopover];
    } else {
        if (self.popover.shown) [self.popover performClose:nil];
        if (self.statusItem) {
            [[NSStatusBar systemStatusBar] removeStatusItem:self.statusItem];
            self.statusItem = nil;
        }
    }
}
- (void)toggleMenuBarPopover:(id)sender {
    if (!self.statusItem.button) return;
    [self ensureMenuBarPopover];
    if (self.popover.shown) {
        [self.popover performClose:sender];
    } else {
        [self.popover showRelativeToRect:self.statusItem.button.bounds ofView:self.statusItem.button preferredEdge:NSRectEdgeMinY];
        [self pushMenubarPayload];
        [self.web evaluateJavaScript:@"window.refreshWatchQuotes&&window.refreshWatchQuotes()" completionHandler:nil];
    }
}
- (void)pushMenubarPayload {
    if (!self.menubarLoaded || !self.lastMenubarJSON.length) return;
    NSString *js = [NSString stringWithFormat:@"window.renderMenuBar&&window.renderMenuBar(%@)", self.lastMenubarJSON];
    [self.menubarWeb evaluateJavaScript:js completionHandler:nil];
}
- (void)showMainWindow {
    if (!self.window.isVisible) [self.window makeKeyAndOrderFront:nil];
    if (self.window.isMiniaturized) [self.window deminiaturize:nil];
    [self.window orderFrontRegardless];
    [NSApp activateIgnoringOtherApps:YES];
}
- (void)applyAppIcon:(id)mode {
    NSString *key = [mode isKindOfClass:NSString.class] ? (NSString *)mode : @"dark";
    NSDictionary *map = @{
        @"dark": @"AppIcon.icns",
        @"dark-green": @"AppIcon-dark-green.icns",
        @"dark-red": @"AppIcon-dark-red.icns",
        @"light": @"AppIcon-light.icns",
        @"light-green": @"AppIcon-light-green.icns",
        @"light-red": @"AppIcon-light-red.icns",
    };
    NSString *name = map[key] ?: @"AppIcon.icns";
    NSURL *url = [NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:name];
    NSImage *img = [[NSImage alloc] initWithContentsOfURL:url];
    if (img) NSApp.applicationIconImage = img;
}
- (NSDictionary *)savedInitialAppearance {
    NSFileManager *fm = NSFileManager.defaultManager;
    NSURL *base = [[fm URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask] firstObject];
    NSURL *file = [[base URLByAppendingPathComponent:@"KLineChart Local" isDirectory:YES] URLByAppendingPathComponent:@"workspace.json"];
    NSData *data = [NSData dataWithContentsOfURL:file];
    if (!data) return @{};
    id obj = [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL];
    if ([obj isKindOfClass:NSDictionary.class] && [obj[@"appearance"] isKindOfClass:NSDictionary.class]) {
        return obj[@"appearance"];
    }
    return @{};
}
+ (NSString *)sanitizedPNGFilename:(id)raw {
    if (![raw isKindOfClass:NSString.class]) return @"Klync.png";
    NSMutableCharacterSet *safe = [NSCharacterSet.alphanumericCharacterSet mutableCopy];
    [safe addCharactersInString:@"-_. "];
    NSString *clean = [[(NSString *)raw componentsSeparatedByCharactersInSet:safe.invertedSet] componentsJoinedByString:@""];
    clean = [clean stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
    if (clean.length >= 4 && [[clean substringFromIndex:clean.length - 4] caseInsensitiveCompare:@".png"] == NSOrderedSame) {
        clean = [clean substringToIndex:clean.length - 4];
    }
    NSMutableCharacterSet *edge = [NSCharacterSet.whitespaceAndNewlineCharacterSet mutableCopy];
    [edge addCharactersInString:@"."];
    clean = [clean stringByTrimmingCharactersInSet:edge];
    if (clean.length > 76) {
        NSRange range = [clean rangeOfComposedCharacterSequenceAtIndex:76];
        clean = [[clean substringToIndex:range.location] stringByTrimmingCharactersInSet:edge];
    }
    return clean.length ? [clean stringByAppendingString:@".png"] : @"Klync.png";
}
- (void)reloadMarket:(id)sender {
    if (self.restoring) return;
    [self.web loadFileURL:self.entry allowingReadAccessToURL:self.entry.URLByDeletingLastPathComponent];
}
- (void)openSettings:(id)sender {
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    [self.web evaluateJavaScript:@"window.openSettingsFromMenuBar&&window.openSettingsFromMenuBar()" completionHandler:nil];
}
- (void)checkUpdates:(id)sender {
    if (self.backupOpen || self.restoring || self.workspaceWriteFailed) {
        NSAlert *alert = [NSAlert new];
        alert.messageText = self.workspaceWriteFailed ? @"工作区尚未保存，请先核对工作区文件和磁盘空间。" : @"请先完成备份与恢复。";
        [alert runModal];
        return;
    }
    [self.updates check];
}
- (void)publishUpdateState:(NSDictionary *)state {
    NSString *version = state[@"available"];
    self.updateItem.title = version.length ? [@"查看更新 · " stringByAppendingString:version] : @"检查更新…";
    NSData *data = [NSJSONSerialization dataWithJSONObject:state options:0 error:nil];
    NSString *payload = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
    NSString *js = [NSString stringWithFormat:@"window.klyncUpdateState?.(%@)", payload];
    [self.web evaluateJavaScript:js completionHandler:nil];
    if (self.menubarLoaded) [self.menubarWeb evaluateJavaScript:js completionHandler:nil];
}
- (void)marketPowerChanged:(NSNotification *)note {
    NSString *script = [note.name isEqual:NSWorkspaceWillSleepNotification]
        ? @"window.dispatchEvent(new Event('klync-sleep'))"
        : @"window.dispatchEvent(new Event('klync-wake'))";
    [self.web evaluateJavaScript:script completionHandler:nil];
}
- (void)applicationDidFinishLaunching:(NSNotification *)note {
    // Installed and preview builds share a workspace, even when run from different paths.
    if ([self anotherCopyRunning]) {
        NSAlert *alert = [NSAlert new];
        alert.messageText = @"已有一个 Klync 正在运行";
        alert.informativeText = @"为防止同时写入同一份数据，请先用 ⌘Q 完全退出另一个版本，再打开这个版本。";
        [alert addButtonWithTitle:@"知道了"];
        [alert runModal];
        [NSApp terminate:nil];
        return;
    }
    [self setUpMenus];
    self.queries = [NSOperationQueue new];
    self.queries.maxConcurrentOperationCount = 6;
    self.running = [NSMutableSet set];
    self.daemonLock = [NSObject new];
    self.daemonBuf = [NSMutableData data];
    self.pendingReplies = [NSMutableDictionary dictionary];
    // One background preparation for the window, menu bar and backup bridge.
    self.pythonReady = dispatch_group_create();
    dispatch_group_async(self.pythonReady, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSURL *base = [NSFileManager.defaultManager URLsForDirectory:NSCachesDirectory inDomains:NSUserDomainMask].firstObject;
        NSString *cache = [base.path stringByAppendingPathComponent:@"local.kimura.klync.market.Python"];
        self.pythonPath = KlyncPrepareBundledPython(NSBundle.mainBundle.resourcePath, cache);
        [self ensurePythonDaemon];
    });
    NSURL *root = NSBundle.mainBundle.resourceURL;
    self.entry = [root URLByAppendingPathComponent:@"web/index.html"];
    self.menubarEntry = [root URLByAppendingPathComponent:@"web/menubar.html"];
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.nonPersistentDataStore;
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"marketBars"];
    [config.userContentController addScriptMessageHandlerWithReply:self contentWorld:WKContentWorld.pageWorld name:@"workspace"];
    self.web = [[KlyncWebView alloc] initWithFrame:NSZeroRect configuration:config];
    if (@available(macOS 14.0, *)) self.idlePolicy = self.web.configuration.preferences.inactiveSchedulingPolicy;
    UNUserNotificationCenter.currentNotificationCenter.delegate = self;
    self.web.navigationDelegate = self;
    self.web.UIDelegate = self;
    NSNotificationCenter *power = NSWorkspace.sharedWorkspace.notificationCenter;
    [power addObserver:self selector:@selector(marketPowerChanged:) name:NSWorkspaceWillSleepNotification object:nil];
    [power addObserver:self selector:@selector(marketPowerChanged:) name:NSWorkspaceDidWakeNotification object:nil];
    self.window = [[NSWindow alloc] initWithContentRect:NSMakeRect(0,0,1200,760)
        styleMask:NSWindowStyleMaskTitled|NSWindowStyleMaskClosable|NSWindowStyleMaskMiniaturizable|NSWindowStyleMaskResizable
        backing:NSBackingStoreBuffered defer:NO];
    self.window.title = @"Klync";
    self.window.titlebarAppearsTransparent = YES;
    self.window.titlebarSeparatorStyle = NSTitlebarSeparatorStyleNone;
    self.window.minSize = NSMakeSize(540,410);
    self.window.releasedWhenClosed = NO;
    self.window.delegate = self;
    self.window.contentView = self.web;
    NSDictionary *initApp = [self savedInitialAppearance];
    NSString *initTheme = [initApp[@"theme"] isKindOfClass:NSString.class] ? initApp[@"theme"] : @"light";
    NSString *initIcon = [initApp[@"iconTheme"] isKindOfClass:NSString.class] ? initApp[@"iconTheme"] : @"dark";
    NSString *effectiveIcon = [initIcon isEqualToString:@"auto"]
        ? ([initTheme isEqualToString:@"light"] ? @"light" : @"dark")
        : initIcon;
    BOOL initMenuBar = [initApp[@"menuBar"] isKindOfClass:NSNumber.class] ? [initApp[@"menuBar"] boolValue] : YES;
    self.menuBarShowPrice = [initApp[@"menuBarPrice"] isKindOfClass:NSNumber.class] ? [initApp[@"menuBarPrice"] boolValue] : NO;
    [self applyTheme:initTheme];
    [self applyAppIcon:effectiveIcon];
    [self applyMenuBarEnabled:initMenuBar];
    [self.window center];
    [self.window setFrameAutosaveName:@"MainMarketWindow"];
    [self.window makeKeyAndOrderFront:nil];
    [NSApp activateIgnoringOtherApps:YES];
    [self reloadMarket:nil];
    __weak typeof(self) weakSelf = self;
    self.updates = [AppUpdates new];
    self.updates.changed = ^(NSDictionary *state) { [weakSelf publishUpdateState:state]; };
    self.updates.unsafeToRestart = ^BOOL {
        return weakSelf.backupOpen || weakSelf.restoring || weakSelf.workspaceWriteFailed;
    };
    [self.updates startWithExistingWorkspace:initApp.count > 0];
#ifdef KLYNC_PREVIEW
    dispatch_group_notify(self.pythonReady, dispatch_get_main_queue(), ^{
        if (!self.stopping) [self.updates startPreviewWithPython:self.pythonPath];
    });
#endif
    // 拦截 Ctrl+Tab / Ctrl+Shift+Tab，避免 AppKit 焦点循环吞掉标签页切换快捷键。
    self.keyMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskKeyDown handler:^NSEvent *(NSEvent *event) {
        if (event.window != weakSelf.window) return event;
        NSEventModifierFlags mods = event.modifierFlags & NSEventModifierFlagDeviceIndependentFlagsMask;
        BOOL isCtrlOnly = (mods & NSEventModifierFlagControl) && !(mods & (NSEventModifierFlagCommand | NSEventModifierFlagOption));
        if (isCtrlOnly && event.keyCode == 48) {
            NSInteger delta = (mods & NSEventModifierFlagShift) ? -1 : 1;
            [weakSelf.web evaluateJavaScript:[NSString stringWithFormat:@"window.cycleWorkspaceTab&&window.cycleWorkspaceTab(%ld)", (long)delta] completionHandler:nil];
            return nil;
        }
        return event;
    }];
}
// Only the trusted workbench may open one blank, scriptless trading surface.
// Its DOM and all callbacks still belong to the original paper desk.
- (BOOL)isPaperRequest:(WKNavigationAction *)action {
    NSString *url = action.request.URL.absoluteString;
    return !action.targetFrame && action.sourceFrame.isMainFrame &&
        action.navigationType == WKNavigationTypeOther &&
        (!url.length || [url isEqual:@"about:blank"]) &&
        [self.web.URL.URLByStandardizingPath.path isEqual:self.entry.URLByStandardizingPath.path];
}
- (void)discardPaperWindow {
    NSWindow *panel = self.paperWindow;
    if (!panel) return;
    self.paperWindow = nil;
    self.paperYielded = NO;
    self.paperWeb.navigationDelegate = nil;
    self.paperWeb.UIDelegate = nil;
    self.paperWeb = nil;
    panel.delegate = nil;
    // Save once, off the drag path, rather than autosaving intermediate frames.
    [panel saveFrameUsingName:@"KlyncPaperTrading"];
    [panel close];
}
- (void)rejoinPaperWindow {
    NSWindow *panel = self.paperWindow;
    if (!panel) return;
    __weak typeof(self) weakSelf = self;
    [self.web evaluateJavaScript:@"window.paperDesk?.rejoin()" completionHandler:^(id result, NSError *error) {
        if (panel == weakSelf.paperWindow) [weakSelf discardPaperWindow];
    }];
}
- (WKWebView *)webView:(WKWebView *)web createWebViewWithConfiguration:(WKWebViewConfiguration *)config
   forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features {
    if (web != self.web || self.paperWindow || self.restoring || self.stopping ||
        ![self isPaperRequest:action] || features.width.integerValue != 396 || features.height.integerValue != 748) return nil;
    NSRect screen = (self.window.screen ?: NSScreen.mainScreen).visibleFrame;
    NSRect base = self.window.frame;
    NSRect content = NSMakeRect(0, 0, 396, MIN(748, NSHeight(screen) - 56));
    KlyncPaperPanel *panel = [[KlyncPaperPanel alloc] initWithContentRect:content
        styleMask:NSWindowStyleMaskTitled | NSWindowStyleMaskResizable | NSWindowStyleMaskClosable
        backing:NSBackingStoreBuffered defer:NO];
    panel.releasedWhenClosed = NO;
    panel.contentMinSize = NSMakeSize(307, 374);
    panel.title = @"模拟交易 · Klync";
    panel.titlebarAppearsTransparent = YES;
    panel.titlebarSeparatorStyle = NSTitlebarSeparatorStyleNone;
    panel.appearance = self.window.appearance;
    panel.backgroundColor = self.window.backgroundColor;
    // Keep the desk above the chart without coupling the two windows' motion.
    panel.floatingPanel = YES;
    panel.hidesOnDeactivate = YES;
    panel.becomesKeyOnlyIfNeeded = NO;
    panel.collectionBehavior = NSWindowCollectionBehaviorFullScreenAuxiliary |
        NSWindowCollectionBehaviorFullScreenDisallowsTiling;
    NSRect frame = panel.frame;
    CGFloat x = NSMaxX(base) + 8;
    if (x + NSWidth(frame) > NSMaxX(screen) && NSMinX(base) - 8 - NSWidth(frame) >= NSMinX(screen))
        x = NSMinX(base) - 8 - NSWidth(frame);
    frame.origin.x = MIN(x, NSMaxX(screen) - NSWidth(frame) - 6);
    frame.origin.y = NSMaxY(base) - NSHeight(frame);
    [panel setFrame:[panel constrainFrameRect:frame toScreen:self.window.screen] display:NO];
    [panel setFrameUsingName:@"KlyncPaperTrading"];
    WKWebView *companion = [[KlyncWebView alloc] initWithFrame:content configuration:config];
    companion.UIDelegate = self;
    companion.navigationDelegate = self;
    companion.underPageBackgroundColor = self.web.underPageBackgroundColor;
    self.paperWindow = panel;
    self.paperWeb = companion;
    panel.contentView = companion;
    panel.delegate = self;
    [panel standardWindowButton:NSWindowZoomButton].enabled = NO;
    [panel makeKeyAndOrderFront:nil];
    return companion;
}
- (void)webViewDidClose:(WKWebView *)web {
    if (web == self.paperWeb) [self discardPaperWindow];
}
- (void)webView:(WKWebView *)web decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decision {
    NSURL *url = action.request.URL;
    if (web == self.web && [self isPaperRequest:action]) {
        decision(WKNavigationActionPolicyAllow); return;
    }
    if (web == self.paperWeb) {
        decision(action.targetFrame.isMainFrame && [url.absoluteString isEqual:@"about:blank"] ?
                 WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
        return;
    }
    NSURL *allowed = (web == self.menubarWeb) ? self.menubarEntry : self.entry;
    BOOL localPage = url.isFileURL && [url.URLByStandardizingPath.path isEqual:allowed.URLByStandardizingPath.path];
    // No remote page is loaded in a WebView with access to the workspace bridge.
    if (web == self.web && action.navigationType == WKNavigationTypeLinkActivated &&
        action.sourceFrame.isMainFrame && action.targetFrame.isMainFrame &&
        [url.scheme isEqual:@"https"] && !url.user && !url.password && !url.port && !url.query && !url.fragment) {
        NSString *path = url.path;
        BOOL bls = [url.host isEqual:@"www.bls.gov"] &&
            [path rangeOfString:@"^/(schedule/[0-9]{4}/[0-9]{2}_sched_list|news[.]release/archives/[a-z0-9]+_[0-9]{8})[.]htm$"
                       options:NSRegularExpressionSearch].location != NSNotFound;
        BOOL bea = [url.host isEqual:@"www.bea.gov"] &&
            ([path isEqual:@"/news/schedule"] || [path isEqual:@"/news/schedule/next-year"] ||
             [path isEqual:@"/news/archive"] ||
             [path rangeOfString:@"^/news/20[0-9]{2}/[a-z0-9-]+$" options:NSRegularExpressionSearch].location != NSNotFound);
        if (bls || bea) [[NSWorkspace sharedWorkspace] openURL:url];
    }
    decision(localPage && action.targetFrame.isMainFrame ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
}
- (void)webView:(WKWebView *)web didCommitNavigation:(WKNavigation *)navigation {
    if (web == self.web) [self discardPaperWindow];
    if (web == self.web && navigation && navigation == self.restoredNavigation) {
        self.restoredNavigation = nil;
        self.workspaceFile = nil;
        self.restoring = NO;
        self.workspaceWriteFailed = NO;
        [self.updates resumeIfSafe];
    }
}
- (void)webView:(WKWebView *)web didFinishNavigation:(WKNavigation *)navigation {
    if (web == self.paperWeb) return;
    if (web == self.menubarWeb) {
        self.menubarLoaded = YES;
        [self pushMenubarPayload];
    }
    [self publishUpdateState:self.updates.status];
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view {
    if (self.stopping) return;
    if (view == self.paperWeb) { [self rejoinPaperWindow]; return; }
    if (view == self.menubarWeb) {
        self.menubarLoaded = NO;
        [self.menubarWeb loadFileURL:self.menubarEntry allowingReadAccessToURL:self.menubarEntry.URLByDeletingLastPathComponent];
    } else {
        [self reloadMarket:nil];
    }
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (self.restoring) return;
    if (message.webView != self.menubarWeb || !message.frameInfo.isMainFrame || !message.frameInfo.request.URL.isFileURL ||
        ![message.frameInfo.request.URL.URLByStandardizingPath.path isEqual:self.menubarEntry.URLByStandardizingPath.path] ||
        ![message.body isKindOfClass:NSDictionary.class]) return;
    NSDictionary *body = (NSDictionary *)message.body;
    NSString *op = body[@"action"];
    if ([op isEqual:@"ready"]) {
        self.menubarLoaded = YES;
        [self pushMenubarPayload];
    } else if ([op isEqual:@"pin"]) {
        self.popoverPinned = [body[@"pinned"] boolValue];
        self.popover.behavior = self.popoverPinned ? NSPopoverBehaviorApplicationDefined : NSPopoverBehaviorTransient;
    } else if ([op isEqual:@"open_main"]) {
        if (!self.popoverPinned) [self.popover performClose:nil];
        [self showMainWindow];
    } else if ([op isEqual:@"open_asset"]) {
        NSString *src = [body[@"source"] isKindOfClass:NSString.class] ? body[@"source"] : @"";
        NSString *sym = [body[@"symbol"] isKindOfClass:NSString.class] ? body[@"symbol"] : @"";
        BOOL askAI = [body[@"askAI"] boolValue];
        if (src.length && sym.length) {
            NSData *d = [NSJSONSerialization dataWithJSONObject:@{@"source":src,@"symbol":sym,@"askAI":@(askAI)} options:0 error:NULL];
            NSString *json = d ? [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding] : nil;
            if (json) {
                [self.web evaluateJavaScript:[NSString stringWithFormat:@"window.openAssetFromMenuBar&&window.openAssetFromMenuBar(%@)", json] completionHandler:nil];
            }
        }
        if (!self.popoverPinned) [self.popover performClose:nil];
        [self showMainWindow];
    } else if ([op isEqual:@"refresh"]) {
        [self.web evaluateJavaScript:@"window.refreshWatchQuotes&&window.refreshWatchQuotes(true)" completionHandler:nil];
    } else if ([op isEqual:@"toggle_show_price"]) {
        [self.web evaluateJavaScript:@"window.toggleMenuBarPrice&&window.toggleMenuBarPrice()" completionHandler:nil];
    } else if ([op isEqual:@"set_ticker_mode"]) {
        NSString *m = [body[@"mode"] isKindOfClass:NSString.class] ? body[@"mode"] : @"off";
        if ([m isEqual:@"off"] || [m isEqual:@"pin"] || [m isEqual:@"rotate"]) {
            [self.web evaluateJavaScript:[NSString stringWithFormat:@"window.setMenuBarTickerMode&&window.setMenuBarTickerMode('%@')", m] completionHandler:nil];
        }
    } else if ([op isEqual:@"toggle_privacy"]) {
        [self.web evaluateJavaScript:@"window.togglePrivacyMode&&window.togglePrivacyMode()" completionHandler:nil];
    } else if ([op isEqual:@"set_pnl_currency"]) {
        NSString *c = [body[@"currency"] isKindOfClass:NSString.class] ? body[@"currency"] : @"native";
        if ([c isEqual:@"native"] || [c isEqual:@"CNY"] || [c isEqual:@"USD"]) {
            [self.web evaluateJavaScript:[NSString stringWithFormat:@"window.setPnlCurrencyFromMenuBar&&window.setPnlCurrencyFromMenuBar('%@')", c] completionHandler:nil];
        }
    } else if ([op isEqual:@"toggle_lock"]) {
        [self.web evaluateJavaScript:@"window.toggleMenuBarLock&&window.toggleMenuBarLock()" completionHandler:nil];
    } else if ([op isEqual:@"remove_watch"] || [op isEqual:@"reorder_watch"] || [op isEqual:@"reorder_group"] ||
               [op isEqual:@"assign_group"] || [op isEqual:@"load_chart"] || [op isEqual:@"save_position"]) {
        NSDictionary *fnMap = @{
            @"remove_watch": @"removeWatchFromMenuBar",
            @"reorder_watch": @"reorderWatchFromMenuBar",
            @"reorder_group": @"reorderGroupFromMenuBar",
            @"assign_group": @"assignGroupFromMenuBar",
            @"load_chart": @"loadMenuBarChart",
            @"save_position": @"savePositionFromMenuBar",
        };
        NSString *fn = fnMap[op];
        NSData *d = [NSJSONSerialization dataWithJSONObject:body options:0 error:NULL];
        NSString *json = d ? [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding] : nil;
        if (fn && json) {
            [self.web evaluateJavaScript:[NSString stringWithFormat:@"window.%@&&window.%@(%@)", fn, fn, json] completionHandler:nil];
        }
    } else if ([op isEqual:@"open_settings"]) {
        if (!self.popoverPinned) [self.popover performClose:nil];
        [self showMainWindow];
        [self.web evaluateJavaScript:@"window.openSettingsFromMenuBar&&window.openSettingsFromMenuBar()" completionHandler:nil];
    } else if ([op isEqual:@"copy_ai_snapshot"] || [op isEqual:@"copy_symbol_snapshot"]) {
        NSString *script = [op isEqual:@"copy_symbol_snapshot"]
            ? @"return await window.copyQuoteFromMenuBar(req);"
            : @"return await window.copyAISnapshot({fromMenuBar:true});";
        [self.web callAsyncJavaScript:script arguments:@{@"req":body} inFrame:nil inContentWorld:WKContentWorld.pageWorld
            completionHandler:^(id result, NSError *error) {
                BOOL copied = !error && [result isEqual:@YES];
                NSString *reply = copied ? @"window.onMenuCopyResult?.(true)" : @"window.onMenuCopyResult?.(false)";
                [self.menubarWeb evaluateJavaScript:reply completionHandler:nil];
            }];
    } else if ([op isEqual:@"check_update"] && body.count == 1) {
        [self checkUpdates:nil];
    } else if ([op isEqual:@"quit"]) {
        [NSApp terminate:nil];
    }
}
- (BOOL)ensurePythonDaemon {
    @synchronized (self.daemonLock) {
        if (self.stopping || !self.pythonPath) return NO;
        if (self.daemonTask && self.daemonTask.running) return YES;
        NSString *worker = [NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"backend/market_request.py"].path;
        NSTask *task = [NSTask new];
        task.executableURL = [NSURL fileURLWithPath:self.pythonPath];
        task.arguments = @[@"-I", @"-B", @"-S", worker, @"--daemon"];
        // A development shell must not redirect the Mac worker into a Windows profile.
        NSMutableDictionary *environment = [NSProcessInfo.processInfo.environment mutableCopy];
        [environment removeObjectsForKeys:@[@"KLYNC_WINDOWS_ROOT", @"KLYNC_BACKUP_HELPER", @"KLYNC_UPDATE_KEY_FILE",
                                            @"__PYVENV_LAUNCHER__", @"PYTHONEXECUTABLE", @"PYTHONHOME", @"PYTHONPATH"]];
        task.environment = environment;
        NSPipe *inPipe = [NSPipe pipe];
        NSPipe *outPipe = [NSPipe pipe];
        task.standardInput = inPipe;
        task.standardOutput = outPipe;
        task.standardError = NSFileHandle.fileHandleWithNullDevice;
        NSError *launchErr = nil;
        if (![task launchAndReturnError:&launchErr]) return NO;
        self.daemonTask = task;
        self.daemonIn = inPipe;
        self.daemonOut = outPipe;
        [self.daemonBuf setLength:0];
        __weak typeof(self) weakSelf = self;
        outPipe.fileHandleForReading.readabilityHandler = ^(NSFileHandle *handle) {
            NSData *chunk = handle.availableData;
            if (!chunk.length) {
                handle.readabilityHandler = nil;
                return;
            }
            [weakSelf handleDaemonOutput:chunk];
        };
        task.terminationHandler = ^(NSTask *ended) {
            [weakSelf handleDaemonTerminated:ended];
        };
        return YES;
    }
}
- (void)handleDaemonOutput:(NSData *)chunk {
    NSMutableArray<NSData *> *lines = [NSMutableArray array];
    @synchronized (self.daemonLock) {
        [self.daemonBuf appendData:chunk];
        const uint8_t *bytes = self.daemonBuf.bytes;
        NSUInteger len = self.daemonBuf.length;
        NSUInteger start = 0;
        for (NSUInteger i = 0; i < len; i++) {
            if (bytes[i] == '\n') {
                if (i > start) [lines addObject:[NSData dataWithBytes:bytes + start length:i - start]];
                start = i + 1;
            }
        }
        if (start > 0) {
            [self.daemonBuf replaceBytesInRange:NSMakeRange(0, start) withBytes:NULL length:0];
        }
    }
    for (NSData *line in lines) {
        id obj = [NSJSONSerialization JSONObjectWithData:line options:0 error:NULL];
        if (![obj isKindOfClass:NSDictionary.class]) continue;
        NSNumber *reqId = obj[@"id"];
        id res = obj[@"res"];
        if (!reqId) continue;
        void (^cb)(id, NSString *) = nil;
        @synchronized (self.daemonLock) {
            cb = self.pendingReplies[reqId];
            if (cb) [self.pendingReplies removeObjectForKey:reqId];
        }
        if (cb && !self.stopping) {
            [[NSOperationQueue mainQueue] addOperationWithBlock:^{
                if (!self.stopping) cb([res isKindOfClass:NSDictionary.class] ? res : @{@"error":@"行情组件没有返回有效数据"}, nil);
            }];
        }
    }
}
- (void)handleDaemonTerminated:(NSTask *)ended {
    NSArray<void (^)(id, NSString *)> *orphans = nil;
    @synchronized (self.daemonLock) {
        if (self.daemonTask != ended) return;
        self.daemonOut.fileHandleForReading.readabilityHandler = nil;
        self.daemonTask = nil;
        self.daemonIn = nil;
        self.daemonOut = nil;
        orphans = self.pendingReplies.allValues;
        [self.pendingReplies removeAllObjects];
    }
    if (!self.stopping && orphans.count) {
        [[NSOperationQueue mainQueue] addOperationWithBlock:^{
            for (void (^cb)(id, NSString *) in orphans) {
                cb(@{@"error":@"行情后台服务已重启，请重试"}, nil);
            }
        }];
    }
}
- (void)runPythonWorker:(NSDictionary *)reqObj localTransfer:(BOOL)transfer reply:(KlyncReply)reply {
    if (![reqObj isKindOfClass:NSDictionary.class]) {
        reply(@{@"error":@"无法识别行情请求"}, nil);
        return;
    }
    dispatch_group_notify(self.pythonReady, dispatch_get_main_queue(), ^{
        if (!self.stopping) [self sendPythonRequest:reqObj localTransfer:transfer reply:reply];
    });
}
- (void)sendPythonRequest:(NSDictionary *)reqObj localTransfer:(BOOL)transfer reply:(KlyncReply)reply {
    if (![self ensurePythonDaemon]) {
        reply(@{@"error":@"无法启动本地行情组件，请检查可用磁盘空间并重启 Klync。若仍失败，请重新安装应用。"}, nil);
        return;
    }
    NSNumber *reqId = nil;
    NSData *wire = nil;
    NSFileHandle *writer = nil;
    @synchronized (self.daemonLock) {
        self.daemonSeq += 1;
        reqId = @(self.daemonSeq);
        NSDictionary *envelope = @{@"id": reqId, @"req": reqObj, @"localTransfer": @(transfer)};
        NSData *json = [NSJSONSerialization dataWithJSONObject:envelope options:0 error:NULL];
        if (!json) {
            reply(@{@"error":@"无法编码行情请求"}, nil);
            return;
        }
        NSMutableData *buf = [json mutableCopy];
        [buf appendBytes:"\n" length:1];
        wire = buf;
        self.pendingReplies[reqId] = [reply copy];
        writer = self.daemonIn.fileHandleForWriting;
    }
    @try {
        [writer writeData:wire];
    } @catch (NSException *ex) {
        void (^cb)(id, NSString *) = nil;
        @synchronized (self.daemonLock) {
            cb = self.pendingReplies[reqId];
            [self.pendingReplies removeObjectForKey:reqId];
        }
        if (cb && !self.stopping) {
            cb(@{@"error":@"行情后台通道中断，请重试"}, nil);
        }
    }
}
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message
                 replyHandler:(void (^)(id, NSString *))reply {
    // Freeze the old page until the replacement document has committed. Delayed
    // quote callbacks from the old workspace must not overwrite restored files.
    if (self.restoring) { reply(nil, @"正在恢复工作台"); return; }
    if (message.webView != self.web || !message.frameInfo.isMainFrame || !message.frameInfo.request.URL.isFileURL ||
        ![message.frameInfo.request.URL.URLByStandardizingPath.path isEqual:self.entry.URLByStandardizingPath.path] ||
        ![message.body isKindOfClass:NSDictionary.class] || ![NSJSONSerialization isValidJSONObject:message.body]) {
        reply(nil, @"无法识别行情请求"); return;
    }
    NSData *encoded = [NSJSONSerialization dataWithJSONObject:message.body options:0 error:NULL];
    if ([message.name isEqual:@"workspace"]) {
        [self handleWorkspace:message.body reply:reply];
        return;
    }
    if (encoded.length > 1024) { reply(nil, @"行情参数太长"); return; }
    [self runPythonWorker:message.body localTransfer:NO reply:reply];
}
- (BOOL)anotherCopyRunning {
    NSString *identifier = NSBundle.mainBundle.bundleIdentifier;
    if (!identifier) return NO;
    for (NSRunningApplication *app in [NSRunningApplication runningApplicationsWithBundleIdentifier:identifier]) {
        if (!app.terminated && app.processIdentifier != NSProcessInfo.processInfo.processIdentifier) return YES;
    }
    return NO;
}
- (void)userNotificationCenter:(UNUserNotificationCenter *)center didReceiveNotificationResponse:(UNNotificationResponse *)response
         withCompletionHandler:(void (^)(void))completionHandler {
    dispatch_async(dispatch_get_main_queue(), ^{
        if ([response.actionIdentifier isEqual:UNNotificationDefaultActionIdentifier] && !self.stopping)
            [self showMainWindow];
        completionHandler();
    });
}
- (void)handleWorkspace:(NSDictionary *)request reply:(void (^)(id, NSString *))reply {
    NSString *op = request[@"action"];
    // This opt-in belongs to this Mac. A restored or imported workspace must
    // neither prompt for permission nor turn on lock-screen notifications.
    if ([op isEqual:@"alert_notifications"] && request.count == 1) {
        if (![NSUserDefaults.standardUserDefaults boolForKey:PriceAlertPreference]) { reply(@NO,nil); return; }
        [UNUserNotificationCenter.currentNotificationCenter getNotificationSettingsWithCompletionHandler:^(UNNotificationSettings *settings) {
            dispatch_async(dispatch_get_main_queue(), ^{
                reply(@(settings.authorizationStatus == UNAuthorizationStatusAuthorized),nil);
            });
        }];
        return;
    }
    if ([op isEqual:@"alert_notifications"] && request.count == 2 &&
        [request[@"enabled"] isKindOfClass:NSNumber.class] &&
        CFGetTypeID((__bridge CFTypeRef)request[@"enabled"]) == CFBooleanGetTypeID()) {
        if (![request[@"enabled"] boolValue]) {
            [NSUserDefaults.standardUserDefaults setBool:NO forKey:PriceAlertPreference];
            reply(@NO,nil); return;
        }
        [UNUserNotificationCenter.currentNotificationCenter requestAuthorizationWithOptions:UNAuthorizationOptionAlert
            completionHandler:^(BOOL granted, NSError *error) {
                dispatch_async(dispatch_get_main_queue(), ^{
                    [NSUserDefaults.standardUserDefaults setBool:granted forKey:PriceAlertPreference];
                    reply(@(granted),nil);
                });
            }];
        return;
    }
    if ([op isEqual:@"price_alert"] && request.count == 2 && [request[@"text"] isKindOfClass:NSString.class]) {
        NSString *text = request[@"text"];
        if (!text.length || text.length > 180 || ![NSUserDefaults.standardUserDefaults boolForKey:PriceAlertPreference]) {
            reply(@NO,nil); return;
        }
        UNMutableNotificationContent *content = [UNMutableNotificationContent new];
        content.title = @"Klync · 价格警报";
        content.body = self.maskPriceAlerts ? @"有一条价格警报触发，请打开 Klync 查看。" : text;
        UNNotificationRequest *item = [UNNotificationRequest requestWithIdentifier:NSUUID.UUID.UUIDString content:content trigger:nil];
        [UNUserNotificationCenter.currentNotificationCenter addNotificationRequest:item withCompletionHandler:^(NSError *error) {
            dispatch_async(dispatch_get_main_queue(), ^{ reply(@(!error),nil); });
        }];
        return;
    }
    if ([op isEqual:@"paper_focus_main"] && request.count == 1) {
        if (!self.paperWindow || self.stopping || self.restoring || self.window.attachedSheet) {
            reply(@NO, nil); return;
        }
        // A floating NSPanel otherwise stays above the K line even after focus moves.
        self.paperYielded = YES;
        [self.paperWindow orderOut:nil];
        [self.window makeKeyAndOrderFront:nil];
        [self.window makeFirstResponder:self.web];
        reply(@YES, nil); return;
    }
    if ([op isEqual:@"paper_resume"] && request.count == 1) {
        if (self.paperYielded && self.window.visible && !self.window.miniaturized)
            [self.paperWindow orderFront:nil];
        self.paperYielded = NO;
        reply(@YES, nil); return;
    }
    if (([op isEqual:@"guide_seen"] || [op isEqual:@"release_seen"]) && request.count == 1) {
        [self.updates markReleaseSeenWithGuide:[op isEqual:@"guide_seen"]];
        reply(@YES, nil);
        return;
    }
    if ([op isEqual:@"update_status"] && request.count == 1) { reply(self.updates.status, nil); return; }
    if ([op isEqual:@"update_auto"] && request.count == 2 &&
        [request[@"enabled"] isKindOfClass:NSNumber.class] &&
        CFGetTypeID((__bridge CFTypeRef)request[@"enabled"]) == CFBooleanGetTypeID()) {
        [self.updates setAutomatic:[request[@"enabled"] boolValue]];
        reply(self.updates.status, nil);
        return;
    }
    if ([op isEqual:@"check_update"] && request.count == 1) {
        reply(@YES, nil);
        dispatch_async(dispatch_get_main_queue(), ^{ [self checkUpdates:nil]; });
        return;
    }
    if ([op isEqual:@"show_backups"]) {
        reply(@([BackupFlow showBackups]), nil);
        return;
    }
    if ([op isEqual:@"export_backup"] || [op isEqual:@"import_backup"]) {
        if (self.updates.installing || self.backupOpen || self.window.attachedSheet) { reply(nil, @"请先完成当前操作"); return; }
        self.backupOpen = YES;
        [BackupFlow beginInWindow:self.window exporting:[op isEqual:@"export_backup"]
                      connections:[request[@"connections"] isEqual:@YES]
                         transfer:^(NSDictionary *job, KlyncReply done) {
            if ([self anotherCopyRunning]) {
                done(nil, @"请先完全退出其他 Klync 实例，再试一次。");
                return;
            }
            if ([job[@"op"] isEqual:@"restore"]) {
                self.restoring = YES;
                if (self.popover.shown) [self.popover performClose:nil];
            }
            [self runPythonWorker:job localTransfer:YES reply:done];
        } completion:^(BOOL restored, BOOL cancelled, NSString *error) {
            self.backupOpen = NO;
            if (!restored) { self.restoring = NO; [self.updates resumeIfSafe]; }
            if (error) { reply(nil, error); return; }
            reply(@(!cancelled), nil);
            if (restored) {
                self.lastMenubarJSON = nil;
                self.menubarLoaded = NO;
                [self.menubarWeb loadFileURL:self.menubarEntry allowingReadAccessToURL:self.menubarEntry.URLByDeletingLastPathComponent];
                self.restoredNavigation = [self.web loadFileURL:self.entry allowingReadAccessToURL:self.entry.URLByDeletingLastPathComponent];
            }
        }];
        return;
    }
    if ([op isEqual:@"theme_catalog"] && request.count == 1) {
        NSURL *file = [NSBundle.mainBundle.resourceURL URLByAppendingPathComponent:@"theme-catalog.json"];
        NSFileHandle *handle = [NSFileHandle fileHandleForReadingFromURL:file error:nil];
        NSData *data = [handle readDataUpToLength:524289 error:nil];
        [handle closeAndReturnError:nil];
        NSString *text = data.length && data.length <= 524288 ?
            [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : nil;
        if (text) reply(text, nil);
        else reply(nil, @"主题目录暂不可用");
        return;
    }
    if ([op isEqual:@"import_theme"] || [op isEqual:@"export_theme"]) {
        BOOL write = [op isEqual:@"export_theme"];
        if (request.count != (write ? 2 : 1) || self.window.attachedSheet || self.restoring || self.stopping) {
            reply(nil, @"暂时无法选择主题文件"); return;
        }
        NSData *data = nil;
        NSSavePanel *picker;
        NSString *suffix = nil;
        if (write) {
            NSString *text = request[@"text"];
            if ([text isKindOfClass:NSString.class] && text.length <= 16384)
                data = [text dataUsingEncoding:NSUTF8StringEncoding];
            suffix = ThemeDocumentSuffix(data);
            if (!suffix) {
                reply(nil, @"作品格式无效或超过 16 KiB"); return;
            }
            picker = NSSavePanel.savePanel;
            picker.nameFieldStringValue = [@"Klync" stringByAppendingString:suffix];
        } else {
            NSOpenPanel *open = NSOpenPanel.openPanel;
            open.allowsMultipleSelection = NO;
            open.resolvesAliases = NO;
            picker = open;
        }
        picker.allowedContentTypes = @[UTTypeJSON];
        picker.extensionHidden = NO;
        picker.message = write ? [@"请保留文件后缀 " stringByAppendingString:suffix] :
            @"选择 Klync 风格、配色或主题 JSON 文件（UTF-8，最多 16 KiB）";
        [picker beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
            if (response != NSModalResponseOK) { reply(@NO,nil); return; }
            NSURL *url = picker.URL;
            struct stat st;
            NSString *name = url.lastPathComponent.lowercaseString;
            BOOL allowed = write ? [name hasSuffix:suffix] : ([name hasSuffix:@".klync-style.json"] ||
                [name hasSuffix:@".klync-palette.json"] || [name hasSuffix:@".klync-theme.json"]);
            if (!url.isFileURL || !allowed ||
                (lstat(url.fileSystemRepresentation, &st) == 0 && !S_ISREG(st.st_mode))) {
                reply(nil, @"请选择正确后缀的 Klync 作品文件"); return;
            }
            if (write) {
                if ([data writeToURL:url options:NSDataWritingAtomic error:nil]) reply(@YES,nil);
                else reply(nil, @"主题导出失败");
                return;
            }
            int fd = open(url.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
            char buf[16385];
            ssize_t n = -1;
            if (fd >= 0) {
                if (fstat(fd, &st) == 0 && S_ISREG(st.st_mode) && st.st_size <= 16384)
                    n = read(fd, buf, sizeof buf);
                close(fd);
            }
            NSString *text = (n > 0 && n == st.st_size && n <= 16384) ?
                [[NSString alloc] initWithBytes:buf length:n encoding:NSUTF8StringEncoding] : nil;
            NSString *expected = text ? ThemeDocumentSuffix([NSData dataWithBytes:buf length:n]) : nil;
            if (expected && [name hasSuffix:expected]) reply(text,nil);
            else reply(nil, @"请检查文件类型、后缀和 UTF-8 编码，文件最大为 16 KiB");
        }];
        return;
    }
    if ([op isEqual:@"theme"]) { [self applyTheme:request[@"theme"]]; reply(@YES,nil); return; }
    if ([op isEqual:@"icon"]) { [self applyAppIcon:request[@"mode"]]; reply(@YES,nil); return; }
    if ([op isEqual:@"menubar_sync"] && [request[@"payload"] isKindOfClass:NSDictionary.class]) {
        NSDictionary *p = (NSDictionary *)request[@"payload"];
        self.maskPriceAlerts = [p[@"privacyMode"] isEqual:@YES];
        if (@available(macOS 14.0, *)) {
            WKPreferences *prefs = self.web.configuration.preferences;
            WKInactiveSchedulingPolicy policy = [p[@"monitorAlerts"] isEqual:@YES] ? WKInactiveSchedulingPolicyNone : self.idlePolicy;
            if (prefs.inactiveSchedulingPolicy != policy) prefs.inactiveSchedulingPolicy = policy;
        }
        if ([p[@"enabled"] isKindOfClass:NSNumber.class]) [self applyMenuBarEnabled:[p[@"enabled"] boolValue]];
        BOOL showPrice = [p[@"showPrice"] isKindOfClass:NSNumber.class] ? [p[@"showPrice"] boolValue] : self.menuBarShowPrice;
        self.menuBarShowPrice = showPrice;
        NSMutableDictionary *enriched = [p mutableCopy];
        enriched[@"pinned"] = @(self.popoverPinned);
        NSData *jsonData = [NSJSONSerialization dataWithJSONObject:enriched options:0 error:NULL];
        if (jsonData) {
            self.lastMenubarJSON = [[NSString alloc] initWithData:jsonData encoding:NSUTF8StringEncoding];
            [self pushMenubarPayload];
        }
        if (self.statusItem.button) {
            NSString *ticker = [p[@"statusText"] isKindOfClass:NSString.class] ? p[@"statusText"] : @"";
            self.statusItem.button.title = (showPrice && ticker.length) ? [@" " stringByAppendingString:ticker] : @"";
        }
        reply(@YES,nil); return;
    }
    if ([op isEqual:@"menubar_chart_data"] && [request[@"payload"] isKindOfClass:NSDictionary.class]) {
        if (self.menubarLoaded) {
            NSData *d = [NSJSONSerialization dataWithJSONObject:request[@"payload"] options:0 error:NULL];
            NSString *json = d ? [[NSString alloc] initWithData:d encoding:NSUTF8StringEncoding] : nil;
            if (json) {
                [self.menubarWeb evaluateJavaScript:[NSString stringWithFormat:@"window.onMenuBarChartData&&window.onMenuBarChartData(%@)", json] completionHandler:nil];
            }
        }
        reply(@YES,nil); return;
    }
    if ([op isEqual:@"menubar_status"]) {
        if (self.statusItem.button && self.menuBarShowPrice) {
            NSString *txt = [request[@"text"] isKindOfClass:NSString.class] ? request[@"text"] : @"";
            self.statusItem.button.title = txt.length ? [@" " stringByAppendingString:txt] : @"";
        }
        reply(@YES,nil); return;
    }
    if ([op isEqual:@"copy_text"] && [request[@"text"] isKindOfClass:NSString.class]) {
        NSPasteboard *pb = [NSPasteboard generalPasteboard];
        [pb clearContents];
        BOOL ok = [pb setString:(NSString *)request[@"text"] forType:NSPasteboardTypeString];
        reply(@(ok), nil); return;
    }
    if ([op isEqual:@"fullscreen"]) { [self.window toggleFullScreen:nil]; reply(@YES,nil); return; }
    if ([op isEqual:@"backend"] && [request[@"payload"] isKindOfClass:NSDictionary.class]) {
        NSData *encoded = [NSJSONSerialization dataWithJSONObject:request[@"payload"] options:0 error:NULL];
        if (!encoded || encoded.length > 65536) { reply(nil, @"配置参数超出大小限制"); return; }
        [self runPythonWorker:request[@"payload"] localTransfer:NO reply:reply];
        return;
    }
    if ([op isEqual:@"png"]) {
        NSString *image = request[@"data"];
        NSString *prefix = @"data:image/png;base64,";
        if (![image isKindOfClass:NSString.class] || ![image hasPrefix:prefix]) { reply(nil,@"图像格式无效"); return; }
        NSData *png = [[NSData alloc] initWithBase64EncodedString:[image substringFromIndex:prefix.length] options:0];
        if (!png.length) { reply(nil,@"图像为空"); return; }
        NSSavePanel *panel = [NSSavePanel savePanel];
        PNGExport *destination = [PNGExport new];
        panel.delegate = destination;
        panel.allowedContentTypes = @[UTTypePNG];
        panel.nameFieldStringValue = [MarketApp sanitizedPNGFilename:request[@"filename"]];
        [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
            if (response != NSModalResponseOK) { reply(@NO,nil); return; }
            NSError *error=nil;
            BOOL ok = [destination writeData:png toURL:panel.URL error:&error];
            reply(ok ? @YES : nil, error.localizedDescription);
        }];
        return;
    }
    NSFileManager *fm = NSFileManager.defaultManager;
    NSURL *base = [[fm URLsForDirectory:NSApplicationSupportDirectory inDomains:NSUserDomainMask] firstObject];
    NSURL *folder = [base URLByAppendingPathComponent:@"KLineChart Local" isDirectory:YES];
    NSURL *file = [folder URLByAppendingPathComponent:@"workspace.json"];
    NSError *error=nil;
    if ([op isEqual:@"load"]) {
        self.workspaceFile = [[WorkspaceFile alloc] initWithURL:file];
        NSDictionary *record = [self.workspaceFile loadWithError:&error];
        self.workspaceWriteFailed = record == nil;
        if (!record) { reply(nil,error.localizedDescription ?: @"无法读取工作区"); return; }
        reply(record,nil); return;
    }
    if ([op isEqual:@"save"] && [request[@"value"] isKindOfClass:NSDictionary.class]) {
        if (![self.workspaceFile save:request[@"value"] error:&error]) {
            self.workspaceWriteFailed = YES;
            reply(nil,error.localizedDescription ?: @"无法保存工作区"); return;
        }
        self.workspaceWriteFailed = NO;
        [self.updates resumeIfSafe];
        reply(@YES,nil); return;
    }
    reply(nil,@"无法识别操作");
}
- (void)windowWillMiniaturize:(NSNotification *)note {
    if (note.object == self.window) [self.paperWindow orderOut:nil];
}
- (void)windowDidDeminiaturize:(NSNotification *)note {
    if (note.object == self.window && !self.paperYielded) [self.paperWindow orderFront:nil];
}
- (BOOL)windowShouldClose:(NSWindow *)sender {
    if (self.restoring) return NO;
    if (sender == self.paperWindow) { [self rejoinPaperWindow]; return NO; }
    if (sender == self.window && self.menuBarEnabled && !self.stopping) {
        [self rejoinPaperWindow];
        [sender orderOut:nil];
        return NO;
    }
    if (sender == self.window) [self discardPaperWindow];
    return YES;
}
- (BOOL)applicationShouldHandleReopen:(NSApplication *)sender hasVisibleWindows:(BOOL)flag {
    if (!flag) [self showMainWindow];
    return YES;
}
- (BOOL)applicationShouldTerminateAfterLastWindowClosed:(NSApplication *)app { return !self.menuBarEnabled; }
- (NSApplicationTerminateReply)applicationShouldTerminate:(NSApplication *)app {
    return (self.backupOpen && self.restoring) ? NSTerminateCancel : NSTerminateNow;
}
- (void)applicationWillTerminate:(NSNotification *)note {
    [NSWorkspace.sharedWorkspace.notificationCenter removeObserver:self];
    [self discardPaperWindow];
    [self.updates stop];
    if (self.keyMonitor) { [NSEvent removeMonitor:self.keyMonitor]; self.keyMonitor = nil; }
    @synchronized (self.daemonLock) {
        self.stopping = YES;
        self.daemonOut.fileHandleForReading.readabilityHandler = nil;
        @try { [self.daemonIn.fileHandleForWriting closeFile]; } @catch (NSException *ex) {}
        if (self.daemonTask.running) [self.daemonTask terminate];
        self.daemonTask = nil;
        [self.pendingReplies removeAllObjects];
    }
    @synchronized (self.running) {
        for (NSTask *task in self.running) if (task.running) [task terminate];
    }
    [self.queries cancelAllOperations];
}
@end

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        NSApplication *app = NSApplication.sharedApplication;
        [app setActivationPolicy:NSApplicationActivationPolicyRegular];
        __attribute__((objc_precise_lifetime)) MarketApp *delegate = [MarketApp new];
        app.delegate = delegate;
        [app run];
        (void)delegate;
    }
    return 0;
}
