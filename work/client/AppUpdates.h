#import <Cocoa/Cocoa.h>

@interface AppUpdates : NSObject
@property(nonatomic,copy) void (^changed)(NSDictionary *);
@property(nonatomic,copy) BOOL (^unsafeToRestart)(void);
@property(nonatomic,readonly) BOOL installing;
- (void)startWithExistingWorkspace:(BOOL)existing;
- (void)check;
- (NSDictionary *)status;
- (void)markReleaseSeenWithGuide:(BOOL)guide;
- (void)setAutomatic:(BOOL)enabled;
- (void)resumeIfSafe;
- (void)stop;
@end
