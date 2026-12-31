#import <Foundation/Foundation.h>

NSArray<NSString *> *KlyncPythonCandidates(void);
// Performs local probes and, if necessary, extraction. Call off the main thread.
NSString *KlyncSelectPython(NSString *resources, NSString *cache, NSArray<NSString *> *candidates);
