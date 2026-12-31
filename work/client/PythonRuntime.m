#import "PythonRuntime.h"
#import <CommonCrypto/CommonDigest.h>
#import <compression.h>
#import <sys/stat.h>
#import <unistd.h>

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

NSString *KlyncPrepareBundledPython(NSString *resources, NSString *cache) {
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
