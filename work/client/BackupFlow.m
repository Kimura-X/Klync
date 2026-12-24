#import "BackupFlow.h"
@import UniformTypeIdentifiers;

// File paths, passphrases and archive contents never pass through the web view.
@interface BackupFlow ()
@property(nonatomic,strong) NSWindow *window;
@property(nonatomic) BOOL exporting;
@property(nonatomic) BOOL connections;
@property(nonatomic,copy) KlyncTransfer transfer;
@property(nonatomic,copy) void (^completion)(BOOL, BOOL, NSString *);
@property(nonatomic,strong) NSURL *url;
@property(nonatomic,copy) NSString *targetState;
@property(nonatomic) BOOL targetExists;
@end

@implementation BackupFlow

+ (BOOL)showBackups {
    NSURL *base = [[NSFileManager.defaultManager URLsForDirectory:NSApplicationSupportDirectory
                                                      inDomains:NSUserDomainMask] firstObject];
    NSURL *folder = [base URLByAppendingPathComponent:@"KLineChart Local/Backups" isDirectory:YES];
    BOOL directory = NO;
    return [NSFileManager.defaultManager fileExistsAtPath:folder.path isDirectory:&directory] && directory
        && [NSWorkspace.sharedWorkspace openURL:folder];
}

+ (void)beginInWindow:(NSWindow *)window exporting:(BOOL)exporting connections:(BOOL)connections
             transfer:(KlyncTransfer)transfer completion:(void (^)(BOOL, BOOL, NSString *))completion {
    BackupFlow *flow = [BackupFlow new];
    flow.window = window;
    flow.exporting = exporting;
    flow.connections = connections;
    flow.transfer = transfer;
    flow.completion = completion;
    [flow chooseFile];
}

- (void)chooseFile {
    NSSavePanel *panel;
    if (self.exporting) {
        panel = NSSavePanel.savePanel;
        NSDateFormatter *date = [NSDateFormatter new];
        date.locale = [NSLocale localeWithLocaleIdentifier:@"en_US_POSIX"];
        date.dateFormat = @"yyyyMMdd-HHmmss";
        panel.nameFieldStringValue = [NSString stringWithFormat:@"Klync-%@.klyncbackup", [date stringFromDate:NSDate.date]];
        panel.prompt = @"下一步";
    } else {
        NSOpenPanel *open = NSOpenPanel.openPanel;
        open.canChooseDirectories = NO;
        open.allowsMultipleSelection = NO;
        open.resolvesAliases = NO;
        open.prompt = @"选择备份";
        panel = open;
    }
    panel.allowedContentTypes = @[[UTType typeWithFilenameExtension:@"klyncbackup" conformingToType:UTTypeData]];
    panel.title = self.exporting ? @"保存加密备份" : @"选择 Klync 备份";
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        if (response != NSModalResponseOK || !panel.URL.isFileURL) {
            self.completion(NO, YES, nil);
            return;
        }
        self.url = panel.URL;
        if (!self.exporting) {
            [self requestPassword:nil];
            return;
        }
        // Keep this selection through password retries. Never resample on submit.
        self.transfer(@{@"op": @"export_target", @"path": self.url.path}, ^(NSDictionary *result, NSString *error) {
            NSString *state = result[@"targetState"];
            NSNumber *exists = result[@"targetExists"];
            if (error || result[@"error"] || ![state isKindOfClass:NSString.class] || state.length != 64 ||
                ![exists isKindOfClass:NSNumber.class] || CFGetTypeID((__bridge CFTypeRef)exists) != CFBooleanGetTypeID()) {
                self.completion(NO, NO, error ?: result[@"error"] ?: @"无法核对目标文件，请重新选择。");
                return;
            }
            self.targetState = state;
            self.targetExists = exists.boolValue;
            [self requestPassword:nil];
        });
    }];
}

- (void)requestPassword:(NSString *)error {
    NSAlert *alert = [NSAlert new];
    alert.messageText = self.exporting ? @"设置备份密码" : @"输入备份密码";
    NSString *scope = self.connections ? @"已包含连接配置、API 密钥和钉钉凭据。" : @"不包含连接配置和接入密钥。";
    NSString *note = self.exporting ? [scope stringByAppendingString:@"请牢记密码，遗忘后无法找回。"]
                                    : @"验证后可预览备份内容，确认前不会覆盖本机数据。";
    BOOL replacing = self.exporting && self.targetExists;
    if (replacing) {
        alert.alertStyle = NSAlertStyleWarning;
        alert.messageText = @"替换已有的加密备份？";
        note = [@"替换后将无法从原文件恢复旧备份。\n" stringByAppendingString:note];
    }
    alert.informativeText = [NSString stringWithFormat:@"%@\n%@%@", self.url.lastPathComponent, note,
                             error ? [@"\n" stringByAppendingString:error] : @""];
    if (replacing) {
        [alert addButtonWithTitle:@"取消"];
        [alert addButtonWithTitle:@"加密并替换"].hasDestructiveAction = YES;
    } else {
        [alert addButtonWithTitle:self.exporting ? @"加密导出" : @"验证并预览"];
        [alert addButtonWithTitle:@"取消"];
    }
    NSView *fields = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 310, self.exporting ? 66 : 28)];
    NSSecureTextField *password = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(0, self.exporting ? 38 : 0, 310, 26)];
    password.placeholderString = self.exporting ? @"至少 8 个字符，建议使用长密码" : @"导出时设置的密码";
    [fields addSubview:password];
    NSSecureTextField *confirm = nil;
    if (self.exporting) {
        confirm = [[NSSecureTextField alloc] initWithFrame:NSMakeRect(0, 0, 310, 26)];
        confirm.placeholderString = @"再次输入密码";
        [fields addSubview:confirm];
        password.nextKeyView = confirm;
    }
    alert.accessoryView = fields;
    alert.window.initialFirstResponder = password;
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        NSString *pass = password.stringValue;
        BOOL matches = !confirm || [pass isEqualToString:confirm.stringValue];
        password.stringValue = @"";
        confirm.stringValue = @"";
        if (response != (replacing ? NSAlertSecondButtonReturn : NSAlertFirstButtonReturn)) {
            self.completion(NO, YES, nil);
        } else if (!matches || [pass stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet].length < 8) {
            [self requestPassword:matches ? @"密码至少需要 8 个字符。" : @"两次输入的密码不一致，请重新输入。"];
        } else {
            [self process:pass];
        }
    }];
}

- (void)process:(NSString *)password {
    NSMutableDictionary *request = [@{@"op": self.exporting ? @"export" : @"preview", @"path": self.url.path,
                                      @"password": password, @"connections": @(self.connections)} mutableCopy];
    if (self.exporting) request[@"targetState"] = self.targetState;
    self.transfer(request, ^(NSDictionary *result, NSString *error) {
        NSString *problem = error ?: result[@"error"];
        if (problem || !result) {
            self.completion(NO, NO, problem ?: @"后台未返回结果，请重试");
        } else if (self.exporting) {
            self.completion(NO, NO, nil);
        } else {
            [self confirmImport:result password:password];
        }
    });
}

- (void)confirmImport:(NSDictionary *)summary password:(NSString *)password {
    if (![summary[@"digest"] isKindOfClass:NSString.class]) {
        self.completion(NO, NO, @"无法读取备份摘要");
        return;
    }
    NSAlert *alert = [NSAlert new];
    alert.alertStyle = NSAlertStyleWarning;
    alert.messageText = @"用这份备份替换本机数据？";
    NSString *scope = [summary[@"connections"] boolValue]
        ? @"将替换本机数据源、AI 和钉钉连接配置及密钥。"
        : @"本机连接配置及密钥将保留。";
    alert.informativeText = [NSString stringWithFormat:
        @"%@ · %@\n\n自选 %@ 项　持仓 %@ 项　提醒 %@ 条\n模拟成交 %@ 笔　脚本 %@ 个　研报 %@ 份\n\n"
         "将覆盖工作区、常规设置、脚本、模拟账本和研报，备份中没有的记录也会移除。%@\n\n"
         "请只导入自己信任的备份。导入前会用同一密码保存本机备份。恢复的策略需手动启用。",
        self.url.lastPathComponent, summary[@"created"], summary[@"watch"], summary[@"positions"],
        summary[@"alerts"], summary[@"trades"], summary[@"scripts"], summary[@"reports"], scope];
    [alert addButtonWithTitle:@"取消"];
    [alert addButtonWithTitle:@"确认替换"].hasDestructiveAction = YES;
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        if (response != NSAlertSecondButtonReturn) {
            self.completion(NO, YES, nil);
            return;
        }
        self.transfer(@{@"op":@"restore", @"path":self.url.path, @"password":password, @"digest":summary[@"digest"]},
                      ^(NSDictionary *result, NSString *error) {
            if (!result[@"recovery"]) {
                self.completion(NO, NO, error ?: result[@"error"] ?: @"恢复未完成，请检查自动备份");
                return;
            }
            NSAlert *done = [NSAlert new];
            done.messageText = @"恢复成功";
            done.informativeText = [NSString stringWithFormat:@"关闭后会重新加载工作台。\n\n原数据已保存为 %@，如需撤销，请用本次导入密码恢复该文件。", result[@"recovery"]];
            [done addButtonWithTitle:@"重新加载"];
            [done addButtonWithTitle:@"查看自动备份并重新加载"];
            [done beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse choice) {
                if (choice == NSAlertSecondButtonReturn) [BackupFlow showBackups];
                self.completion(YES, NO, nil);
            }];
        });
    }];
}
@end
