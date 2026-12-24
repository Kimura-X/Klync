#import "PNGExport.h"
#import <errno.h>
#import <fcntl.h>
#import <stdio.h>
#import <sys/stat.h>
#import <unistd.h>

static BOOL reject(NSError **error, NSString *message) {
    if (error) *error = [NSError errorWithDomain:@"Klync.PNGExport" code:1
                                        userInfo:@{NSLocalizedDescriptionKey:message}];
    return NO;
}

static BOOL diskError(NSError **error, int code) {
    if (error) *error = [NSError errorWithDomain:NSPOSIXErrorDomain code:code userInfo:nil];
    return NO;
}

// Keep the system's /var and /tmp spellings usable without resolving links
// elsewhere in a user-selected path. O_NOFOLLOW_ANY covers every component.
static int openFolder(NSURL *url) {
    NSString *path = url.URLByDeletingLastPathComponent.path;
    for (NSString *alias in @[@"/var", @"/tmp", @"/etc"]) {
        if ([path isEqual:alias] || [path hasPrefix:[alias stringByAppendingString:@"/"]]) {
            NSString *real = [@"/private" stringByAppendingString:alias];
            NSString *target = [NSFileManager.defaultManager destinationOfSymbolicLinkAtPath:alias error:NULL];
            if ([target isEqual:real] || [target isEqual:[real substringFromIndex:1]])
                path = [@"/private" stringByAppendingString:path];
            break;
        }
    }
    return open(path.fileSystemRepresentation, O_RDONLY | O_DIRECTORY | O_CLOEXEC | O_NOFOLLOW_ANY);
}

static BOOL sameItem(struct stat a, struct stat b) {
    return a.st_dev == b.st_dev && a.st_ino == b.st_ino;
}

static BOOL sameTime(struct timespec a, struct timespec b) {
    return a.tv_sec == b.tv_sec && a.tv_nsec == b.tv_nsec;
}

@implementation PNGExport {
    int _directory;
    NSURL *_url;
    BOOL _replacing;
    struct stat _original;
}

- (instancetype)init {
    if ((self = [super init])) _directory = -1;
    return self;
}

- (void)dealloc {
    if (_directory >= 0) close(_directory);
}

- (BOOL)panel:(id)sender validateURL:(NSURL *)url error:(NSError **)error {
    if (_directory >= 0) close(_directory);
    _directory = -1;
    _url = nil;
    if (!url.isFileURL || !url.path.isAbsolutePath || ![url.pathExtension.lowercaseString isEqual:@"png"])
        return reject(error, @"请选择本机的 PNG 文件。");
    _directory = openFolder(url);
    if (_directory < 0)
        return reject(error, @"保存目录不可用或包含链接，请选择实际文件夹。");
    _replacing = fstatat(_directory, url.lastPathComponent.fileSystemRepresentation,
                         &_original, AT_SYMLINK_NOFOLLOW) == 0;
    if (!_replacing && errno != ENOENT) return diskError(error, errno);
    if (_replacing && !S_ISREG(_original.st_mode))
        return reject(error, @"无法替换链接或其他特殊文件，请选择普通 PNG 文件。");
    _url = [url copy];
    return YES;
}

- (BOOL)publish:(NSString *)temporary error:(NSError **)error {
    // Recheck the path after writing, but publish relative to the original
    // open directory so a last-moment redirect cannot retarget the rename.
    struct stat held, named, current;
    int check = openFolder(_url);
    BOOL matches = check >= 0 && !fstat(check, &named) && !fstat(_directory, &held) && sameItem(named, held);
    if (check >= 0) close(check);
    if (!matches) return reject(error, @"保存目录已更改或移走，请重新选择。");
    const char *name = _url.lastPathComponent.fileSystemRepresentation;
    if (_replacing && (fstatat(_directory, name, &current, AT_SYMLINK_NOFOLLOW) ||
                       !S_ISREG(current.st_mode) || !sameItem(current, _original) ||
                       current.st_size != _original.st_size ||
                       !sameTime(current.st_mtimespec, _original.st_mtimespec) ||
                       !sameTime(current.st_ctimespec, _original.st_ctimespec)))
        return reject(error, @"原图片已更改或移走，未覆盖文件，请重新选择。");
    if (!renameatx_np(_directory, temporary.fileSystemRepresentation, _directory, name,
                      _replacing ? 0 : RENAME_EXCL)) return YES;
    if (errno == EEXIST) return reject(error, @"同名文件已出现，未覆盖文件，请重新选择。");
    return diskError(error, errno);
}

- (BOOL)writeData:(NSData *)data toURL:(NSURL *)url error:(NSError **)error {
    if (!_url || !url.isFileURL || ![_url.path isEqual:url.path] || !data.length)
        return reject(error, @"快照或保存位置已更改，请重新选择。");
    NSString *temporary = [NSString stringWithFormat:@".klync-%@.tmp", NSUUID.UUID.UUIDString];
    int fd = openat(_directory, temporary.fileSystemRepresentation, O_WRONLY | O_CREAT | O_EXCL | O_CLOEXEC, 0600);
    if (fd < 0) return diskError(error, errno);
    NSFileHandle *out = [[NSFileHandle alloc] initWithFileDescriptor:fd closeOnDealloc:YES];
    BOOL written = [out writeData:data error:error];
    BOOL closed = [out closeAndReturnError:written ? error : NULL];
    BOOL saved = written && closed && [self publish:temporary error:error];
    if (!saved) unlinkat(_directory, temporary.fileSystemRepresentation, 0);
    _url = nil;
    return saved;
}
@end
