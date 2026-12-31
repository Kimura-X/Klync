#import "PythonRuntime.h"
#import <sys/stat.h>

#define CHECK(x) do { if (!(x)) { fprintf(stderr, "FAIL Mac Python line %d\n", __LINE__); return 1; } } while (0)

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        CHECK(argc == 3);
        NSFileManager *fm = NSFileManager.defaultManager;
        NSString *resources = @(argv[1]), *home = @(argv[2]);
        NSString *cache = [home stringByAppendingPathComponent:@"本地 runtime"];
        // A working system interpreter on the build machine must never bypass extraction.
        NSString *python = KlyncPrepareBundledPython(resources, cache);
        CHECK([python hasPrefix:[cache stringByAppendingString:@"/"]]);
        struct stat first, second;
        CHECK(stat(python.fileSystemRepresentation, &first) == 0);
        CHECK([KlyncPrepareBundledPython(resources, cache) isEqual:python]);
        CHECK(stat(python.fileSystemRepresentation, &second) == 0 && first.st_ino == second.st_ino);
        NSString *root = python.stringByDeletingLastPathComponent.stringByDeletingLastPathComponent;
        NSString *lib = [root stringByAppendingPathComponent:@"lib/python313.zip"];
        CHECK([@"broken" writeToFile:lib atomically:YES encoding:NSUTF8StringEncoding error:nil]);
        CHECK([KlyncPrepareBundledPython(resources, cache) isEqual:python]);
        CHECK([fm removeItemAtPath:python error:nil]);
        CHECK([fm createSymbolicLinkAtPath:python withDestinationPath:@"/usr/bin/true" error:nil]);
        CHECK([KlyncPrepareBundledPython(resources, cache) isEqual:python]);
        CHECK([python.stringByResolvingSymlinksInPath isEqual:python.stringByStandardizingPath]);

        // Probe the packaged interpreter here, never by spawning an extra process at app startup.
        NSDictionary *env = @{@"HOME":home, @"TMPDIR":home, @"PATH":@"/usr/bin:/bin"};
        NSTask *probe = [NSTask new];
        probe.executableURL = [NSURL fileURLWithPath:python];
        probe.environment = env;
        NSString *check = @"import sys, ssl, sqlite3, ctypes, pathlib\n"
                           "root = pathlib.Path(sys.argv[1]).resolve()\n"
                           "assert pathlib.Path(sys.executable).resolve() == root / 'bin/python3'\n"
                           "assert all(pathlib.Path(p).resolve().is_relative_to(root) for p in sys.path)\n"
                           "assert ssl.create_default_context().cert_store_stats()['x509_ca']";
        probe.arguments = @[@"-I", @"-B", @"-S", @"-c", check, root];
        CHECK([probe launchAndReturnError:nil]);
        [probe waitUntilExit];
        CHECK(probe.terminationStatus == 0);

        // Exercise the packaged worker with the same isolated flags, without credentials or a feed.
        NSTask *task = [NSTask new];
        task.executableURL = [NSURL fileURLWithPath:python];
        task.arguments = @[@"-I", @"-B", @"-S", [resources stringByAppendingPathComponent:@"backend/market_request.py"], @"--daemon"];
        task.environment = env;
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
        CHECK(!KlyncPrepareBundledPython(home, cache));
        NSString *bad = [home stringByAppendingPathComponent:@"PythonRuntime"];
        CHECK([fm copyItemAtPath:[resources stringByAppendingPathComponent:@"PythonRuntime"] toPath:bad error:nil]);
        NSString *damaged = [bad stringByAppendingPathComponent:@"python313.zip.xz"];
        CHECK([@"broken" writeToFile:damaged atomically:YES encoding:NSUTF8StringEncoding error:nil]);
        NSString *empty = [home stringByAppendingPathComponent:@"empty"];
        CHECK(!KlyncPrepareBundledPython(home, empty));
        CHECK([fm contentsOfDirectoryAtPath:empty error:nil].count == 0);
        CHECK([fm fileExistsAtPath:python]);
        puts("PASS bundled-only Mac Python, offline extraction, reuse, integrity recovery and packaged daemon");
    }
}
