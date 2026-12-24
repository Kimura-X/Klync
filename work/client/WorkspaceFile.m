#import "WorkspaceFile.h"
#import <errno.h>
#import <fcntl.h>
#import <stdio.h>
#import <sys/stat.h>
#import <unistd.h>

static NSError *failure(NSString *message) {
    return [NSError errorWithDomain:@"Klync.Workspace" code:1
                          userInfo:@{NSLocalizedDescriptionKey:message}];
}

static NSError *diskError(int code) {
    if (code == EWOULDBLOCK || code == EBUSY)
        return failure(@"工作区文件正被占用，请稍后重试。");
    return [NSError errorWithDomain:NSPOSIXErrorDomain code:code userInfo:nil];
}

@implementation WorkspaceFile {
    NSURL *_url;
    NSData *_original;   // Exact last loaded/saved bytes. nil records a missing file.
    BOOL _loaded;
}
- (instancetype)initWithURL:(NSURL *)url {
    if ((self = [super init])) _url = [url copy];
    return self;
}

// Darwin advisory locks only. Limit total backoff on the UI thread to 30 ms.
// Open again after each busy result so a writer cannot invalidate an earlier check.
- (int)openWithLock:(int)lock {
    for (int attempt = 0; ; ++attempt) {
        int fd = open(_url.fileSystemRepresentation, O_RDONLY | O_NOFOLLOW | O_NONBLOCK | lock);
        if (fd >= 0 || attempt == 3 || (errno != EWOULDBLOCK && errno != EBUSY)) return fd;
        usleep(5000 * (attempt + 1));
    }
}

- (NSData *)readFile:(int)fd error:(NSError **)error {
    struct stat st;
    if (fstat(fd, &st) || !S_ISREG(st.st_mode)) {
        if (error) *error = failure(@"工作区不是普通文件，无法读取。");
        return nil;
    }
    NSFileHandle *input = [[NSFileHandle alloc] initWithFileDescriptor:fd closeOnDealloc:NO];
    return [input readDataToEndOfFileAndReturnError:error];
}

- (NSDictionary *)loadWithError:(NSError **)error {
    _loaded = NO;
    _original = nil;
    int fd = [self openWithLock:O_SHLOCK];
    if (fd < 0) {
        if (errno == ENOENT) { _loaded = YES; return @{}; }
        if (error) *error = diskError(errno);
        return nil;
    }
    NSData *data = [self readFile:fd error:error];
    close(fd);
    if (!data) return nil;
    // Separate mutable arrays prevent WKWebView from aliasing empty JS arrays.
    id record = [NSJSONSerialization JSONObjectWithData:data options:NSJSONReadingMutableContainers error:error];
    if (![record isKindOfClass:NSDictionary.class]) {
        if (error) *error = failure(@"无法读取工作区。");
        return nil;
    }
    _loaded = YES;
    _original = data;
    return record;
}

- (BOOL)conflict:(NSError **)error {
    _loaded = NO;
    if (error) *error = failure(@"工作区文件已更改或移走，已暂停保存。请核对文件后重新打开 Klync。");
    return NO;
}

- (BOOL)publish:(const char *)staged error:(NSError **)error {
    const char *path = _url.fileSystemRepresentation;
    if (!_original) {
        if (renamex_np(staged, path, RENAME_EXCL) == 0) return YES;
        if (errno == EEXIST) return [self conflict:error];
        if (error) *error = diskError(errno);
        return NO;
    }
    int fd = [self openWithLock:O_EXLOCK];
    if (fd < 0) {
        if (errno == ENOENT || errno == ELOOP) return [self conflict:error];
        if (error) *error = diskError(errno);
        return NO;
    }
    @try {
        NSData *current = [self readFile:fd error:error];
        if (!current) return NO;
        // A sync client can replace the directory entry without locking the old inode.
        struct stat held, named;
        if (![current isEqualToData:_original] || fstat(fd, &held) || lstat(path, &named) ||
            held.st_dev != named.st_dev || held.st_ino != named.st_ino || named.st_size != current.length)
            return [self conflict:error];
        if (rename(staged, path) == 0) return YES;
        if (error) *error = diskError(errno);
        return NO;
    } @finally {
        close(fd);
    }
}

- (BOOL)save:(NSDictionary *)record error:(NSError **)error {
    if (!_loaded) return [self conflict:error];
    NSData *data = [NSJSONSerialization dataWithJSONObject:record options:0 error:error];
    if (!data) return NO;
    NSURL *folder = _url.URLByDeletingLastPathComponent;
    if (![NSFileManager.defaultManager createDirectoryAtURL:folder withIntermediateDirectories:YES
                                                attributes:nil error:error]) return NO;
    // Stage in the same directory with private permissions. Never truncate the original.
    char staged[PATH_MAX];
    NSURL *pattern = [folder URLByAppendingPathComponent:@".workspace.XXXXXX"];
    if (![pattern getFileSystemRepresentation:staged maxLength:sizeof(staged)]) {
        if (error) *error = diskError(ENAMETOOLONG);
        return NO;
    }
    int fd = mkstemp(staged);
    if (fd < 0) {
        if (error) *error = diskError(errno);
        return NO;
    }
    NSFileHandle *out = [[NSFileHandle alloc] initWithFileDescriptor:fd closeOnDealloc:YES];
    BOOL written = [out writeData:data error:error];
    BOOL closed = [out closeAndReturnError:written ? error : NULL];
    if (!written || !closed || ![self publish:staged error:error]) {
        unlink(staged);
        return NO;
    }
    _original = data;
    return YES;
}
@end
