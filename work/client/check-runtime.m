#import "PythonRuntime.h"
#import <sys/stat.h>

#define CHECK(x) do { if (!(x)) { fprintf(stderr, "FAIL Mac Python line %d\n", __LINE__); return 1; } } while (0)

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        CHECK(argc == 4);
        NSFileManager *fm = NSFileManager.defaultManager;
        NSString *resources = @(argv[1]), *home = @(argv[2]), *local = @(argv[3]);
        NSString *cache = [home stringByAppendingPathComponent:@"本地 runtime"];
        NSString *shim = [home stringByAppendingPathComponent:@"python3"];
        CHECK([fm createSymbolicLinkAtPath:shim withDestinationPath:@"/usr/bin/python3" error:nil]);
        CHECK(![KlyncPythonCandidates() containsObject:@"/usr/bin/python3"]);
        CHECK([KlyncSelectPython(resources, cache, @[local]) isEqual:local.stringByResolvingSymlinksInPath]);
        CHECK(![fm fileExistsAtPath:cache]);

        // No developer tools or known Python. Never search PATH, follow the CLT shim, or accept
        // an executable just because it exits successfully.
        NSArray *broken = @[shim, @"/usr/bin/true", @"/no/python3"];
        NSString *python = KlyncSelectPython(resources, cache, broken);
        CHECK([python hasPrefix:[cache stringByAppendingString:@"/"]]);
        struct stat first, second;
        CHECK(stat(python.fileSystemRepresentation, &first) == 0);
        CHECK([KlyncSelectPython(resources, cache, @[]) isEqual:python]);
        CHECK(stat(python.fileSystemRepresentation, &second) == 0 && first.st_ino == second.st_ino);
        NSString *root = python.stringByDeletingLastPathComponent.stringByDeletingLastPathComponent;
        NSString *lib = [root stringByAppendingPathComponent:@"lib/python313.zip"];
        CHECK([@"broken" writeToFile:lib atomically:YES encoding:NSUTF8StringEncoding error:nil]);
        CHECK([KlyncSelectPython(resources, cache, @[]) isEqual:python]);
        CHECK([fm removeItemAtPath:python error:nil]);
        CHECK([fm createSymbolicLinkAtPath:python withDestinationPath:local error:nil]);
        CHECK([KlyncSelectPython(resources, cache, @[]) isEqual:python]);
        CHECK([python.stringByResolvingSymlinksInPath isEqual:python.stringByStandardizingPath]);

        // Exercise the packaged worker with the same isolated flags, without credentials or a feed.
        NSTask *task = [NSTask new];
        task.executableURL = [NSURL fileURLWithPath:python];
        task.arguments = @[@"-I", @"-B", @"-S", [resources stringByAppendingPathComponent:@"backend/market_request.py"], @"--daemon"];
        task.environment = @{@"HOME":home, @"TMPDIR":home, @"PATH":@"/usr/bin:/bin"};
        NSPipe *input = NSPipe.pipe, *output = NSPipe.pipe;
        task.standardInput = input;
        task.standardOutput = output;
        CHECK([task launchAndReturnError:nil]);
        [input.fileHandleForWriting writeData:[@"{\"id\":1,\"req\":{\"op\":\"desktop_ready\"}}\n" dataUsingEncoding:NSUTF8StringEncoding]];
        [input.fileHandleForWriting closeFile];
        NSData *line = output.fileHandleForReading.readDataToEndOfFile;
        [task waitUntilExit];
        NSDictionary *reply = [NSJSONSerialization JSONObjectWithData:line options:0 error:nil];
        CHECK(task.terminationStatus == 0 && [reply[@"res"][@"ready"] boolValue] && [reply[@"res"][@"timeZones"] intValue] == 7);
        CHECK(!KlyncSelectPython(home, cache, @[]));
        NSString *bad = [home stringByAppendingPathComponent:@"PythonRuntime"];
        CHECK([fm copyItemAtPath:[resources stringByAppendingPathComponent:@"PythonRuntime"] toPath:bad error:nil]);
        NSString *damaged = [bad stringByAppendingPathComponent:@"python313.zip.xz"];
        CHECK([@"broken" writeToFile:damaged atomically:YES encoding:NSUTF8StringEncoding error:nil]);
        NSString *empty = [home stringByAppendingPathComponent:@"empty"];
        CHECK(!KlyncSelectPython(home, empty, @[]));
        CHECK([fm contentsOfDirectoryAtPath:empty error:nil].count == 0);
        CHECK([fm fileExistsAtPath:python]);
        puts("PASS Mac Python selection, offline extraction, reuse, integrity recovery and packaged daemon");
    }
}
