#import "PNGExport.h"

#define CHECK(x) do { if (!(x)) { fprintf(stderr, "FAIL PNG line %d\n", __LINE__); return 1; } } while (0)

int main(void) {
    @autoreleasepool {
        NSFileManager *fm = NSFileManager.defaultManager;
        NSURL *base = [fm.temporaryDirectory URLByAppendingPathComponent:NSUUID.UUID.UUIDString isDirectory:YES];
        NSURL *folder = [base URLByAppendingPathComponent:@"快照/子目录" isDirectory:YES];
        NSURL *file = [folder URLByAppendingPathComponent:@"中文 价格.png"];
        NSURL *other = [folder URLByAppendingPathComponent:@"其他.png"];
        NSURL *link = [base URLByAppendingPathComponent:@"目录链接"];
        NSData *one = [@"one" dataUsingEncoding:NSUTF8StringEncoding];
        NSData *two = [@"two" dataUsingEncoding:NSUTF8StringEncoding];
        NSError *error = nil;
        PNGExport *save = [PNGExport new];
        CHECK([fm createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:nil error:&error]);
        @try {
            CHECK([save panel:save validateURL:file error:&error]);
            CHECK([save writeData:one toURL:file error:&error]);
            CHECK([save panel:save validateURL:file error:&error]);
            CHECK([save writeData:two toURL:file error:&error]);
            CHECK([[NSData dataWithContentsOfURL:file] isEqual:two]);
            CHECK([fm createSymbolicLinkAtURL:link withDestinationURL:folder.URLByDeletingLastPathComponent error:&error]);
            NSURL *linked = [link URLByAppendingPathComponent:@"子目录/重定向.png"];
            CHECK(![save panel:save validateURL:linked error:&error]);
            CHECK(![save writeData:one toURL:linked error:&error]);
            CHECK(![fm fileExistsAtPath:linked.path]);
            CHECK([fm createSymbolicLinkAtURL:other withDestinationURL:file error:&error]);
            CHECK(![save panel:save validateURL:other error:&error]);
            CHECK([fm removeItemAtURL:other error:&error]);
            CHECK([save panel:save validateURL:other error:&error]);
            CHECK([one writeToURL:other atomically:YES]);
            CHECK(![save writeData:two toURL:other error:&error]);
            CHECK([[NSData dataWithContentsOfURL:other] isEqual:one]);
            CHECK([save panel:save validateURL:other error:&error]);
            CHECK([two writeToURL:other atomically:YES]);
            CHECK(![save writeData:one toURL:other error:&error]);
            CHECK([[NSData dataWithContentsOfURL:other] isEqual:two]);
            CHECK([save panel:save validateURL:file error:&error]);
            CHECK(![save writeData:one toURL:other error:&error]);
            NSURL *newFile = [folder URLByAppendingPathComponent:@"新建.png"];
            CHECK([save panel:save validateURL:newFile error:&error]);
            NSURL *moved = [base URLByAppendingPathComponent:@"原目录"];
            CHECK([fm moveItemAtURL:folder toURL:moved error:&error]);
            CHECK([fm createDirectoryAtURL:folder withIntermediateDirectories:YES attributes:nil error:&error]);
            CHECK(![save writeData:one toURL:newFile error:&error]);
            CHECK([fm contentsOfDirectoryAtPath:folder.path error:&error].count == 0);
            CHECK([fm contentsOfDirectoryAtPath:moved.path error:&error].count == 2);
            puts("PASS native PNG selection, create, replace, directory changes, links and cleanup");
        } @finally {
            [fm removeItemAtURL:base error:NULL];
        }
    }
    return 0;
}
