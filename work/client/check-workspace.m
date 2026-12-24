#import "WorkspaceFile.h"
#import <sys/file.h>
#import <unistd.h>

#define CHECK(x) do { if (!(x)) { fprintf(stderr, "FAIL workspace line %d\n", __LINE__); return 1; } } while (0)

int main(void) {
    @autoreleasepool {
        NSFileManager *fm = NSFileManager.defaultManager;
        NSURL *base = [fm.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString isDirectory:YES];
        NSURL *url = [base URLByAppendingPathComponent:@"中文 工作区.json"];
        WorkspaceFile *s = [[WorkspaceFile alloc] initWithURL:url];
        NSError *error = nil;
        NSDictionary *one = @{@"id":@1, @"a":@[], @"b":@[]};
        NSDictionary *two = @{@"id":@2};
        CHECK(![s save:one error:&error]);
        CHECK([[s loadWithError:&error] isEqual:@{}]);
        CHECK([s save:one error:&error]);
        NSDictionary *loaded = [s loadWithError:&error];
        CHECK([loaded isEqual:one] && loaded[@"a"] != loaded[@"b"]);
        CHECK([s save:two error:&error]);
        CHECK([s save:one error:&error]);
        NSData *external = [@"{\"id\":5}" dataUsingEncoding:NSUTF8StringEncoding];
        CHECK([s save:two error:&error]);
        NSDictionary *attrs = [fm attributesOfItemAtPath:url.path error:&error];
        CHECK([attrs[NSFileSize] unsignedIntegerValue] == external.length);
        CHECK([external writeToURL:url atomically:NO]);
        CHECK([fm setAttributes:@{NSFileModificationDate:attrs[NSFileModificationDate]} ofItemAtPath:url.path error:&error]);
        CHECK(![s save:one error:&error] && [error.localizedDescription containsString:@"已暂停保存"]);
        CHECK(![s save:two error:&error] && [[NSData dataWithContentsOfURL:url] isEqual:external]);
        CHECK([[[s loadWithError:&error] objectForKey:@"id"] isEqual:@5]);
        CHECK([fm removeItemAtURL:url error:&error]);
        CHECK(![s save:one error:&error] && ![fm fileExistsAtPath:url.path]);
        CHECK([[s loadWithError:&error] isEqual:@{}]);
        CHECK([external writeToURL:url atomically:YES]);
        CHECK(![s save:one error:&error] && [[NSData dataWithContentsOfURL:url] isEqual:external]);
        CHECK([s loadWithError:&error] != nil);
        int lock = open(url.fileSystemRepresentation, O_RDONLY | O_EXLOCK | O_NONBLOCK);
        CHECK(lock >= 0);
        CHECK(![s save:one error:&error] && [error.localizedDescription containsString:@"占用"]);
        CHECK([[NSData dataWithContentsOfURL:url] isEqual:external]);
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 5 * NSEC_PER_MSEC),
                       dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{ close(lock); });
        CHECK([s save:one error:&error]);
        CHECK([[s loadWithError:&error] isEqual:one]);
        int editor = open(url.fileSystemRepresentation, O_WRONLY | O_EXLOCK | O_NONBLOCK);
        CHECK(editor >= 0);
        dispatch_after(dispatch_time(DISPATCH_TIME_NOW, 4 * NSEC_PER_MSEC),
                       dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
            ftruncate(editor, 0);
            write(editor, external.bytes, external.length);
            close(editor);
        });
        CHECK(![s save:two error:&error] && [error.localizedDescription containsString:@"已暂停保存"]);
        CHECK([[NSData dataWithContentsOfURL:url] isEqual:external]);
        CHECK([@"[" writeToURL:url atomically:YES encoding:NSUTF8StringEncoding error:&error]);
        CHECK(![s loadWithError:&error] && ![s save:one error:&error]);
        CHECK([[NSString stringWithContentsOfURL:url encoding:NSUTF8StringEncoding error:&error] isEqual:@"["]);
        NSURL *other = [base URLByAppendingPathComponent:@"other.json"];
        CHECK([fm moveItemAtURL:url toURL:other error:&error]);
        CHECK([fm createSymbolicLinkAtURL:url withDestinationURL:other error:&error]);
        CHECK(![s loadWithError:&error] && ![s save:two error:&error]);
        CHECK([fm destinationOfSymbolicLinkAtPath:url.path error:&error] != nil);
        CHECK([fm contentsOfDirectoryAtPath:base.path error:&error].count == 2);
        CHECK([fm removeItemAtURL:base error:&error]);
        puts("PASS native workspace writes, same-size edit, move, first save, locks, reload, invalid JSON and symlinks");
    }
    return 0;
}
