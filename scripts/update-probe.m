#import <Cocoa/Cocoa.h>
#import <Sparkle/Sparkle.h>

@interface Probe:NSObject <SPUUpdaterDelegate>
@property(nonatomic,strong) SPUStandardUpdaterController *controller;
@end
@implementation Probe
- (void)updater:(SPUUpdater *)updater didFindValidUpdate:(SUAppcastItem *)item {
    printf("PASS Sparkle signed update %s\n", item.versionString.UTF8String);
    exit(0);
}
- (void)updaterDidNotFindUpdate:(SPUUpdater *)updater error:(NSError *)error {
    printf("NO_UPDATE\n");exit(10);
}
- (void)updater:(SPUUpdater *)updater didAbortWithError:(NSError *)error {
    NSLog(@"Rejected: %@",error);exit(11);
}
@end
int main(void) {
    @autoreleasepool {
        Probe *probe = [Probe new];
        probe.controller = [[SPUStandardUpdaterController alloc] initWithStartingUpdater:NO updaterDelegate:probe userDriverDelegate:nil];
        NSError *e=nil;
        if (![probe.controller.updater startUpdater:&e]) {NSLog(@"FAIL %@",e); return 2;}
        [probe.controller.updater checkForUpdateInformation];
        [[NSRunLoop mainRunLoop] runUntilDate:[NSDate dateWithTimeIntervalSinceNow:10]];
        NSLog(@"Timed out with %@",probe.controller);
        return 3;
    }
}
