#import "PythonRuntime.h"
#import <CommonCrypto/CommonDigest.h>
#import <compression.h>
#import <mach/machine.h>
#import <sys/stat.h>
#import <unistd.h>

NSArray<NSString *> *KlyncPythonCandidates(void) {
    // Never resolve python3 through PATH, xcrun or the macOS developer-tools launcher.
    return @[@"/Library/Developer/CommandLineTools/usr/bin/python3",
             @"/Applications/Xcode.app/Contents/Developer/usr/bin/python3",
             @"/Library/Frameworks/Python.framework/Versions/Current/bin/python3",
             @"/opt/homebrew/bin/python3", @"/usr/local/bin/python3"];
}

static BOOL NativeInterpreter(NSString *path) {
    struct stat file, shim;
    if (stat(path.fileSystemRepresentation, &file) || !S_ISREG(file.st_mode) ||
        ![NSFileManager.defaultManager isExecutableFileAtPath:path]) return NO;
    if (!stat("/usr/bin/python3", &shim) && file.st_dev == shim.st_dev && file.st_ino == shim.st_ino) return NO;
    NSURL *url = [NSURL fileURLWithPath:path];
    NSArray *arch = CFBridgingRelease(CFBundleCopyExecutableArchitecturesForURL((__bridge CFURLRef)url));
    return [arch containsObject:@(CPU_TYPE_ARM64)];
}

static BOOL Probe(NSString *python, NSString *resources, NSString *home) {
    // Import the real backend without starting the daemon, opening user stores or making requests.
    NSString *check = @"import sys, ssl, sqlite3, ctypes\n"
                       "sys.path.insert(0, sys.argv[1])\n"
                       "import market_request\n"
                       "if (sys.version_info >= (3, 9) and market_request.request({'op':'desktop_ready'}).get('ready')"
                       " and ssl.create_default_context().cert_store_stats()['x509_ca']): print('Klync-ready')";
    NSTask *task = [NSTask new];
    task.executableURL = [NSURL fileURLWithPath:python];
    task.arguments = @[@"-I", @"-B", @"-S", @"-c", check, [resources stringByAppendingPathComponent:@"backend"]];
    task.environment = @{@"HOME":home, @"TMPDIR":home, @"PATH":@"/usr/bin:/bin"};
    task.currentDirectoryURL = [NSURL fileURLWithPath:home];
    task.standardInput = task.standardError = NSFileHandle.fileHandleWithNullDevice;
    NSPipe *output = NSPipe.pipe;
    task.standardOutput = output;
    dispatch_semaphore_t done = dispatch_semaphore_create(0);
    task.terminationHandler = ^(NSTask * __unused ended) { dispatch_semaphore_signal(done); };
    if (![task launchAndReturnError:nil]) return NO;
    if (dispatch_semaphore_wait(done, dispatch_time(DISPATCH_TIME_NOW, 4 * NSEC_PER_SEC))) {
        if (task.running) [task terminate];
        return NO;
    }
    NSData *ready = [@"Klync-ready\n" dataUsingEncoding:NSUTF8StringEncoding];
    return !task.terminationStatus && [output.fileHandleForReading.availableData isEqual:ready];
}

static NSData *Digest(NSData *data) {
    unsigned char bytes[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(data.bytes, (CC_LONG)data.length, bytes);
    return [NSData dataWithBytes:bytes length:sizeof(bytes)];
}

static BOOL Directory(NSString *path, NSArray *entries) {
    struct stat st;
    if (lstat(path.fileSystemRepresentation, &st) || !S_ISDIR(st.st_mode)) return NO;
    NSArray *names = [NSFileManager.defaultManager contentsOfDirectoryAtPath:path error:nil];
    return names && [[NSSet setWithArray:names] isEqualToSet:[NSSet setWithArray:entries]];
}

static BOOL VerifiedFile(NSString *path, NSDictionary *spec) {
    struct stat st;
    if (lstat(path.fileSystemRepresentation, &st) || !S_ISREG(st.st_mode) ||
        st.st_size != [spec[@"size"] longLongValue]) return NO;
    NSData *data = [NSData dataWithContentsOfFile:path options:NSDataReadingMappedIfSafe error:nil];
    return data && [Digest(data) isEqual:spec[@"sha256"]];
}

static BOOL ValidRuntime(NSString *root, NSDictionary *specs) {
    // Also reject extra files on Python's module search path, including pyvenv.cfg.
    NSString *exe = [root stringByAppendingPathComponent:@"bin/python3"];
    return Directory(root, @[@"bin", @"lib"]) &&
           Directory([root stringByAppendingPathComponent:@"bin"], @[@"python3"]) &&
           Directory([root stringByAppendingPathComponent:@"lib"], @[@"python313.zip", @"python3.13"]) &&
           Directory([root stringByAppendingPathComponent:@"lib/python3.13"], @[@"lib-dynload"]) &&
           Directory([root stringByAppendingPathComponent:@"lib/python3.13/lib-dynload"], @[]) &&
           VerifiedFile(exe, specs[@"python3"]) && [NSFileManager.defaultManager isExecutableFileAtPath:exe] &&
           VerifiedFile([root stringByAppendingPathComponent:@"lib/python313.zip"], specs[@"python313.zip"]);
}

static BOOL Expand(NSString *source, NSString *path, NSDictionary *spec) {
    NSUInteger size = [spec[@"size"] unsignedIntegerValue];
    NSString *name = [path.lastPathComponent stringByAppendingString:@".xz"];
    NSData *packed = [NSData dataWithContentsOfFile:[source stringByAppendingPathComponent:name]];
    if (!packed.length) return NO;
    NSMutableData *data = [NSMutableData dataWithLength:size + 1];
    size_t count = compression_decode_buffer(data.mutableBytes, data.length, packed.bytes,
                                             packed.length, NULL, COMPRESSION_LZMA);
    if (count != size) return NO;
    data.length = count;
    return [Digest(data) isEqual:spec[@"sha256"]] && [data writeToFile:path atomically:YES];
}

static NSString *BundledPython(NSString *resources, NSString *cache) {
    NSFileManager *fm = NSFileManager.defaultManager;
    NSString *source = [resources stringByAppendingPathComponent:@"PythonRuntime"];
    NSData *manifest = [NSData dataWithContentsOfFile:[source stringByAppendingPathComponent:@"manifest.plist"]];
    if (!manifest.length || !cache.length) return nil;
    NSDictionary *specs = [NSPropertyListSerialization propertyListWithData:manifest options:0 format:NULL error:nil];
    if (![specs isKindOfClass:NSDictionary.class]) return nil;
    for (NSString *name in @[@"python3", @"python313.zip"]) {
        NSDictionary *spec = specs[name];
        if (![spec isKindOfClass:NSDictionary.class] || ![spec[@"size"] isKindOfClass:NSNumber.class] ||
            ![spec[@"size"] unsignedIntegerValue] || [spec[@"size"] unsignedIntegerValue] > 32 * 1024 * 1024 ||
            ![spec[@"sha256"] isKindOfClass:NSData.class] || [spec[@"sha256"] length] != CC_SHA256_DIGEST_LENGTH) return nil;
    }
    NSString *key = [[Digest(manifest) base64EncodedStringWithOptions:0] stringByReplacingOccurrencesOfString:@"/" withString:@"_"];
    NSString *root = [cache stringByAppendingPathComponent:key];
    NSString *exe = [root stringByAppendingPathComponent:@"bin/python3"];
    NSDictionary *private = @{NSFilePosixPermissions:@0700};
    if (![fm createDirectoryAtPath:cache withIntermediateDirectories:YES attributes:private error:nil]) return nil;
    struct stat st;
    if (lstat(cache.fileSystemRepresentation, &st) || !S_ISDIR(st.st_mode) ||
        st.st_uid != getuid() || (st.st_mode & 0022)) return nil;
    if (ValidRuntime(root, specs)) return exe;

    // Publish only a complete, verified pair. Never write through a damaged cache entry.
    NSString *temp = [cache stringByAppendingPathComponent:NSUUID.UUID.UUIDString];
    NSString *bin = [temp stringByAppendingPathComponent:@"bin/python3"];
    NSString *lib = [temp stringByAppendingPathComponent:@"lib/python313.zip"];
    NSString *modules = [temp stringByAppendingPathComponent:@"lib/python3.13/lib-dynload"];
    if (![fm createDirectoryAtPath:temp withIntermediateDirectories:NO attributes:private error:nil]) return nil;
    BOOL ok = [fm createDirectoryAtPath:bin.stringByDeletingLastPathComponent withIntermediateDirectories:NO attributes:private error:nil] &&
              [fm createDirectoryAtPath:modules withIntermediateDirectories:YES attributes:private error:nil] &&
              Expand(source, bin, specs[@"python3"]) && Expand(source, lib, specs[@"python313.zip"]) &&
              !chmod(bin.fileSystemRepresentation, 0700) && ValidRuntime(temp, specs);
    if (ok) {
        if (!lstat(root.fileSystemRepresentation, &st)) [fm removeItemAtPath:root error:nil];
        if ([fm moveItemAtPath:temp toPath:root error:nil]) return exe;
    }
    [fm removeItemAtPath:temp error:nil];
    return nil;
}

NSString *KlyncSelectPython(NSString *resources, NSString *cache, NSArray<NSString *> *candidates) {
    NSFileManager *fm = NSFileManager.defaultManager;
    NSString *home = [fm.temporaryDirectory.path stringByAppendingPathComponent:NSUUID.UUID.UUIDString];
    if (![fm createDirectoryAtPath:home withIntermediateDirectories:NO attributes:@{NSFilePosixPermissions:@0700} error:nil]) return nil;
    @try {
        for (NSString *candidate in candidates) {
            NSString *path = candidate.stringByResolvingSymlinksInPath;
            if (NativeInterpreter(path) && Probe(path, resources, home)) return path;
        }
        NSString *python = BundledPython(resources, cache);
        return python && Probe(python, resources, home) ? python : nil;
    } @finally {
        [fm removeItemAtPath:home error:nil];
    }
}
