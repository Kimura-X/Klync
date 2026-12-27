#import "AppUpdates.h"
#import <Sparkle/Sparkle.h>

@interface AppUpdates () <SPUUpdaterDelegate, SPUStandardUserDriverDelegate>
@property(nonatomic,strong) SPUStandardUpdaterController *controller;
@property(nonatomic,copy) NSString *available;
@property(nonatomic,copy) NSString *message;
@property(nonatomic,copy) void (^deferred)(void);
@property(nonatomic) BOOL installing;
@property(nonatomic) BOOL checking;
#ifdef KLYNC_PREVIEW
@property(nonatomic,strong) NSTask *preview;
@property(nonatomic,strong) NSPipe *lifetime;
#endif
@end

@implementation AppUpdates
// Machine-local UI state. A preview must never acknowledge the stable release.
- (BOOL)isPreviewBuild {
    NSDictionary *info = NSBundle.mainBundle.infoDictionary;
    return !info[@"SUPublicEDKey"] || [info[@"KlyncUpdatePreview"] boolValue] || [info[@"KlyncLocalInstall"] boolValue];
}
- (NSString *)releaseKey {
    return self.isPreviewBuild ? @"KlyncLastPreview" : @"KlyncLastRelease";
}
- (NSString *)guideKey {
    return self.isPreviewBuild ? @"KlyncPreviewGuideShown" : @"KlyncGuideShown";
}
- (void)markReleaseSeenWithGuide:(BOOL)guide {
    NSString *version = NSBundle.mainBundle.infoDictionary[@"CFBundleShortVersionString"];
    NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
    [defaults setObject:version forKey:self.releaseKey];
    if (guide) [defaults setBool:YES forKey:self.guideKey];
}
- (NSDictionary *)status {
    NSDictionary *info = NSBundle.mainBundle.infoDictionary;
    SPUUpdater *updater = self.controller.updater;
    return @{@"lastVersion":[NSUserDefaults.standardUserDefaults stringForKey:self.releaseKey] ?: @"",
             @"version":info[@"CFBundleShortVersionString"], @"build":info[@"CFBundleVersion"],
             @"guideShown":@([NSUserDefaults.standardUserDefaults boolForKey:self.guideKey]),
             @"preview":@(self.isPreviewBuild), @"enabled":@(updater != nil),
             @"localInstall":@([info[@"KlyncLocalInstall"] boolValue]),
             @"automatic":@(updater.automaticallyChecksForUpdates), @"available":self.available ?: @"",
             @"checked":@(updater.lastUpdateCheckDate.timeIntervalSince1970 * 1000),
             @"busy":@(self.checking || self.installing), @"message":self.message ?: @""};
}
- (void)publish {
    if (self.changed) self.changed(self.status);
}
- (void)start {
    if (!NSBundle.mainBundle.infoDictionary[@"SUPublicEDKey"]) {
        self.message = @"当前开发构建未配置更新通道。";
        [self publish];
        return;
    }
#ifdef KLYNC_PREVIEW
    // Only the local test build has this child. No external network, no credentials or persistent daemon.
    NSURL *feed = [NSURL URLWithString:NSBundle.mainBundle.infoDictionary[@"SUFeedURL"]];
    self.lifetime = NSPipe.pipe;
    NSPipe *ready = NSPipe.pipe;
    self.preview = [NSTask new];
    self.preview.executableURL = [NSURL fileURLWithPath:@"/usr/bin/python3"];
    self.preview.arguments = @[@"-I", @"-B", [NSBundle.mainBundle.resourcePath stringByAppendingPathComponent:@"UpdatePreview/serve.py"], feed.port.stringValue];
    self.preview.environment = @{@"PATH":@"/usr/bin:/bin"};
    self.preview.standardInput = self.lifetime;
    self.preview.standardOutput = ready;
    if (![self.preview launchAndReturnError:nil]) {
        self.message = @"无法启动本机更新测试。";
        [self publish];
        return;
    }
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_UTILITY, 0), ^{
        NSData *line = ready.fileHandleForReading.availableData;
        dispatch_async(dispatch_get_main_queue(), ^{
            if (line.length && self.preview.running) [self beginChecking];
            else { self.message = @"本机更新测试服务不可用，请重启应用。"; [self publish]; }
        });
    });
#else
    [self beginChecking];
#endif
}
- (void)beginChecking {
    self.controller = [[SPUStandardUpdaterController alloc] initWithStartingUpdater:NO updaterDelegate:self userDriverDelegate:self];
    if (![self.controller.updater startUpdater:nil]) {
        self.controller = nil;
        self.message = @"无法初始化更新组件。";
    }
    [self publish];
}
- (void)stop {
#ifdef KLYNC_PREVIEW
    [self.lifetime.fileHandleForWriting closeFile];
#endif
}
- (void)setAutomatic:(BOOL)enabled {
    self.controller.updater.automaticallyChecksForUpdates = enabled;
    [self publish];
}
- (void)check {
    if (self.controller.updater.canCheckForUpdates) {
        [self.controller checkForUpdates:nil];
    } else if (!self.controller) {
        NSAlert *alert = [NSAlert new];
        alert.messageText = self.message ?: @"更新服务正在启动，请稍后重试。";
        [alert runModal];
    }
}
- (BOOL)updater:(SPUUpdater *)updater mayPerformUpdateCheck:(SPUUpdateCheck)kind error:(NSError **)error {
    self.message = nil;
    self.checking = YES;
    [self publish];
    return YES;
}
- (BOOL)supportsGentleScheduledUpdateReminders { return YES; }
- (BOOL)standardUserDriverShouldHandleShowingScheduledUpdate:(SUAppcastItem *)item andInImmediateFocus:(BOOL)focus {
    return NO;
}
- (void)standardUserDriverWillHandleShowingUpdate:(BOOL)handled forUpdate:(SUAppcastItem *)item state:(SPUUserUpdateState *)state {
    self.checking = NO;
    self.available = [item.displayVersionString isEqual:NSBundle.mainBundle.infoDictionary[@"CFBundleShortVersionString"]]
        ? [@"构建 " stringByAppendingString:item.versionString] : item.displayVersionString;
    [self publish];
}
- (void)updaterDidNotFindUpdate:(SPUUpdater *)updater error:(NSError *)error {
    self.message = @"已是最新版本";
    self.available = nil;
    self.checking = NO;
    [self publish];
}
- (void)updater:(SPUUpdater *)updater willDownloadUpdate:(SUAppcastItem *)item withRequest:(NSMutableURLRequest *)request {
    self.message = @"正在下载更新…";
    self.installing = YES;
    [self publish];
}
- (BOOL)updater:(SPUUpdater *)updater shouldPostponeRelaunchForUpdate:(SUAppcastItem *)item untilInvokingBlock:(void (^)(void))install {
    self.installing = YES;
    if (!self.unsafeToRestart()) return NO;
    self.deferred = install;
    self.message = @"请先完成备份或保存工作区，再继续更新。";
    [self publish];
    return YES;
}
- (void)resumeIfSafe {
    if (!self.deferred || self.unsafeToRestart()) return;
    void (^resume)(void) = self.deferred;
    self.deferred = nil;
    dispatch_async(dispatch_get_main_queue(), resume);
}
- (void)updater:(SPUUpdater *)updater didFinishUpdateCycleForUpdateCheck:(SPUUpdateCheck)kind error:(NSError *)error {
    if ([error.domain isEqual:SUSparkleErrorDomain] && error.code == SUInstallationCanceledError)
        self.message = @"已取消更新。";
    else if ([error.domain isEqual:SUSparkleErrorDomain] && error.code == SUAppcastParseError)
        self.message = @"更新清单格式无效，无法检查新版本。";
    else if ([error.domain isEqual:SUSparkleErrorDomain] && error.code == SUAppcastError)
        self.message = @"暂时无法读取更新清单，请稍后重试。";
    else if ([error.domain isEqual:SUSparkleErrorDomain] && error.code == SUSignatureError)
        self.message = @"更新签名验证失败，已停止更新。";
    else if (error && !([error.domain isEqual:SUSparkleErrorDomain] && error.code == SUNoUpdateError))
        self.message = @"未能完成更新，请稍后重试。";
    else if (self.installing) self.message = nil;
    self.checking = self.installing = NO;
    self.available = nil;
    self.deferred = nil;
    [self publish];
}
@end
