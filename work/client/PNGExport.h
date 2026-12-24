#import <AppKit/AppKit.h>

// The panel owns the user's decision to create or replace a file.
@interface PNGExport : NSObject <NSOpenSavePanelDelegate>
- (BOOL)writeData:(NSData *)data toURL:(NSURL *)url error:(NSError **)error;
@end
