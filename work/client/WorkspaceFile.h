#import <Foundation/Foundation.h>

// One instance per main web view. All calls are serialized by the native bridge.
@interface WorkspaceFile : NSObject
- (instancetype)initWithURL:(NSURL *)url;
- (NSDictionary *)loadWithError:(NSError **)error;
- (BOOL)save:(NSDictionary *)record error:(NSError **)error;
@end
