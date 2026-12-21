#import <Cocoa/Cocoa.h>

typedef void (^KlyncReply)(id value, NSString *error);
typedef void (^KlyncTransfer)(NSDictionary *request, KlyncReply reply);

@interface BackupFlow : NSObject
+ (void)beginInWindow:(NSWindow *)window exporting:(BOOL)exporting connections:(BOOL)connections
             transfer:(KlyncTransfer)transfer completion:(void (^)(BOOL restored, BOOL cancelled, NSString *error))completion;
+ (BOOL)showBackups;
@end
