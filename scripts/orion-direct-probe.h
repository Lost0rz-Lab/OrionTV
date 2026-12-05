// Included by the tvOS native-project patch, never by the Android build.
// Security boundary note:
// - Enforces HTTPS-only on port 443, rejects credentials/fragments/IP literals/internal DNS suffixes,
//   blocks /orion & /media-proxy paths, and blocks the configured API origin on initial URL and every
//   HTTP redirect hop (max 3 GET/HEAD redirects, stripping Cookie/Authorization/Origin/Referer).
// - High-level NSURLSession does not inspect post-DNS resolved A/AAAA socket peer IPs prior to connect(),
//   so wildcard/rebinding DNS records pointing to private IPs remain bounded by mandatory TLS validation
//   on port 443, ephemeral credential-less session config, and capped byte-range sampling (<= 256 KiB).
#import <React/RCTBridgeModule.h>
#import <Foundation/Foundation.h>
#import <QuartzCore/QuartzCore.h>

static NSNumber *OrionEffectivePort(NSURL *url) {
  if (url.port != nil) return url.port;
  NSString *scheme = url.scheme.lowercaseString;
  if ([scheme isEqualToString:@"https"]) return @443;
  if ([scheme isEqualToString:@"http"]) return @80;
  return @(-1);
}

static NSURL *OrionNormalizedBlockedOrigin(NSString *rawBase) {
  if (![rawBase isKindOfClass:[NSString class]] || !rawBase.length || rawBase.length > 4096) return nil;
  NSURL *parsed = [NSURL URLWithString:rawBase];
  if (!parsed.scheme.length || !parsed.host.length) return nil;
  NSURLComponents *origin = [NSURLComponents new];
  origin.scheme = parsed.scheme.lowercaseString;
  origin.host = parsed.host.lowercaseString;
  origin.port = parsed.port;
  return origin.URL;
}

static BOOL OrionSameOriginAsBlocked(NSURL *url, NSURL *blockedOrigin) {
  if (!url || !blockedOrigin || !blockedOrigin.host.length) return NO;
  NSString *uScheme = url.scheme.lowercaseString ?: @"";
  NSString *bScheme = blockedOrigin.scheme.lowercaseString ?: @"";
  NSString *uHost = url.host.lowercaseString ?: @"";
  NSString *bHost = blockedOrigin.host.lowercaseString ?: @"";
  if (![uScheme isEqualToString:bScheme] || ![uHost isEqualToString:bHost]) return NO;
  return [OrionEffectivePort(url) isEqualToNumber:OrionEffectivePort(blockedOrigin)];
}

static BOOL OrionPublicDirectURL(NSURL *url, NSURL *blockedOrigin) {
  NSString *rawStr = url.absoluteString;
  if (!rawStr.length || rawStr.length > 4096) return NO;
  NSString *host = url.host.lowercaseString;
#if TARGET_OS_SIMULATOR
  NSURL *fixture = [NSURL URLWithString:NSProcessInfo.processInfo.environment[@"ORION_HOME_FIXTURE_BASE"] ?: @""];
  if ([fixture.host isEqualToString:@"127.0.0.1"] && [fixture.scheme isEqualToString:@"https"] &&
      [fixture.path isEqualToString:@"/orion"] && fixture.port && [url.port isEqual:fixture.port] &&
      [host isEqualToString:fixture.host] && [url.scheme isEqualToString:@"https"] &&
      [url.path isEqualToString:@"/direct-fixture/sample.ts"] && !url.user.length && !url.password.length && !url.query.length && !url.fragment.length) return YES;
#endif
  if (OrionSameOriginAsBlocked(url, blockedOrigin)) return NO;
  if (![url.scheme.lowercaseString isEqualToString:@"https"] || !host.length ||
      url.user.length || url.password.length || url.fragment.length ||
      (url.port && url.port.integerValue != 443) || ![host containsString:@"."] ||
      [host hasPrefix:@"."] || [host hasSuffix:@"."] ||
      [host rangeOfString:@".."].location != NSNotFound ||
      [host hasSuffix:@".local"] || [host hasSuffix:@".localhost"] ||
      [host hasSuffix:@".internal"] || [host hasSuffix:@".lan"] ||
      [host hasSuffix:@".home.arpa"] || [host hasSuffix:@".localdomain"] ||
      [host hasSuffix:@".intranet"] || [host hasSuffix:@".private"] || [host hasSuffix:@".corp"] ||
      [host containsString:@":"] ||
      [host rangeOfString:@"^[0-9.]+$" options:NSRegularExpressionSearch].location != NSNotFound ||
      [host rangeOfString:@"\\.[0-9]+$" options:NSRegularExpressionSearch].location != NSNotFound ||
      [host rangeOfString:@"(^|\\.)0x[0-9a-f]+($|\\.)" options:NSRegularExpressionSearch].location != NSNotFound ||
      [url.path isEqualToString:@"/orion"] || [url.path hasPrefix:@"/orion/"] ||
      [url.path isEqualToString:@"/media-proxy"] || [url.path hasPrefix:@"/media-proxy/"]) return NO;
  return YES;
}

@interface OrionSampleTask : NSObject
@property(nonatomic,strong) NSURLSessionDataTask *task;
@property(nonatomic,strong) NSMutableData *bytes;
@property(nonatomic,strong) NSURL *finalURL;
@property(nonatomic,strong) NSURL *blockedOrigin;
@property(nonatomic,copy) RCTPromiseResolveBlock resolve;
@property(nonatomic,copy) RCTPromiseRejectBlock reject;
@property(nonatomic,assign) NSUInteger limit;
@property(nonatomic,assign) BOOL manifest;
@property(nonatomic,assign) BOOL capped;
@property(nonatomic,assign) BOOL finished;
@property(nonatomic,assign) NSInteger redirects;
@property(nonatomic,assign) CFTimeInterval start;
@property(nonatomic,assign) CFTimeInterval headersAt;
@property(nonatomic,assign) CFTimeInterval headers;
@property(nonatomic,assign) NSInteger status;
- (void)finish:(NSError *)error;
- (void)cancelProbeTask;
- (void)handleRedirect:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completionHandler;
- (void)handleResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler;
- (void)handleData:(NSData *)data forTask:(NSURLSessionDataTask *)task;
@end

@implementation OrionSampleTask
- (void)finish:(NSError *)error {
  @synchronized(self) {
    if (self.finished) return;
    self.finished = YES;
  }
  const CFTimeInterval now = CACurrentMediaTime();
  const double elapsed = MAX(1, (now - self.start) * 1000);
  const double transferMs = self.headersAt > 0 ? MAX(1, (now - self.headersAt) * 1000) : elapsed;
  if ((error && !self.capped) || self.status < 200 || self.status >= 300 ||
      !self.bytes.length || (self.manifest && self.capped) ||
      !OrionPublicDirectURL(self.finalURL, self.blockedOrigin)) {
    self.reject(@"DIRECT_PROBE", @"Direct sample unavailable", error);
  } else {
    NSMutableDictionary *result = [@{
      @"bytes": @(self.bytes.length),
      @"elapsedMs": @(elapsed),
      @"responseMs": @(MAX(1, self.headers)),
      @"transferMs": @(transferMs),
      @"url": self.finalURL.absoluteString ?: @""
    } mutableCopy];
    if (self.manifest) {
      NSString *text = [[NSString alloc] initWithData:self.bytes encoding:NSUTF8StringEncoding];
      if (!text) {
        self.reject(@"DIRECT_PROBE", @"Invalid playlist", nil);
        return;
      }
      result[@"text"] = text;
    }
    self.resolve(result);
  }
}

- (void)cancelProbeTask {
  [self finish:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorCancelled userInfo:nil]];
  [self.task cancel];
}

- (void)handleRedirect:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completionHandler {
  NSString *method = (request.HTTPMethod ?: @"GET").uppercaseString;
  if (++self.redirects > 3 || !OrionPublicDirectURL(request.URL, self.blockedOrigin) ||
      (![method isEqualToString:@"GET"] && ![method isEqualToString:@"HEAD"])) {
    completionHandler(nil);
    return;
  }
  NSMutableURLRequest *next = [request mutableCopy];
  next.HTTPShouldHandleCookies = NO;
  [next setValue:nil forHTTPHeaderField:@"Cookie"];
  [next setValue:nil forHTTPHeaderField:@"Authorization"];
  [next setValue:nil forHTTPHeaderField:@"Proxy-Authorization"];
  [next setValue:nil forHTTPHeaderField:@"Origin"];
  [next setValue:nil forHTTPHeaderField:@"Referer"];
  [next setValue:@"identity" forHTTPHeaderField:@"Accept-Encoding"];
  if (!self.manifest) [next setValue:@"bytes=0-200703" forHTTPHeaderField:@"Range"];
  completionHandler(next);
}

- (void)handleResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
  self.status = [(NSHTTPURLResponse *)response statusCode];
  self.finalURL = response.URL;
  self.headersAt = CACurrentMediaTime();
  self.headers = (self.headersAt - self.start) * 1000;
  completionHandler(self.status >= 200 && self.status < 300 && OrionPublicDirectURL(response.URL, self.blockedOrigin)
    ? NSURLSessionResponseAllow
    : NSURLSessionResponseCancel);
}

- (void)handleData:(NSData *)data forTask:(NSURLSessionDataTask *)task {
  NSUInteger remaining = self.limit - self.bytes.length;
  if (data.length > remaining) {
    if (remaining) [self.bytes appendData:[data subdataWithRange:NSMakeRange(0, remaining)]];
    self.capped = YES;
    [task cancel];
  } else {
    [self.bytes appendData:data];
    if (!self.manifest && self.bytes.length >= self.limit) {
      self.capped = YES;
      [task cancel];
    }
  }
}
@end

@interface OrionDirectProbe : NSObject <RCTBridgeModule, NSURLSessionDataDelegate>
@property(nonatomic,strong) NSMutableDictionary<NSString *,OrionSampleTask *> *tasks;
@property(nonatomic,strong) NSMutableDictionary<NSNumber *,OrionSampleTask *> *tasksByIdentifier;
@property(nonatomic,strong) NSURLSession *sharedSession;
@property(nonatomic,strong) NSOperationQueue *delegateQueue;
- (OrionSampleTask *)probeForTask:(NSURLSessionTask *)task;
- (void)performSample:(NSString *)raw manifest:(BOOL)manifest token:(NSString *)token blockedBase:(NSString *)blockedBase resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject;
@end

@implementation OrionDirectProbe
RCT_EXPORT_MODULE(OrionDirectProbe)
+ (BOOL)requiresMainQueueSetup { return NO; }

RCT_EXPORT_METHOD(sample:(NSString *)raw manifest:(BOOL)manifest
  resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [self performSample:raw manifest:manifest token:NSUUID.UUID.UUIDString blockedBase:@"" resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(sampleWithOrigin:(NSString *)raw manifest:(BOOL)manifest blockedBase:(NSString *)blockedBase
  resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [self performSample:raw manifest:manifest token:NSUUID.UUID.UUIDString blockedBase:blockedBase resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(sampleCancelable:(NSString *)raw manifest:(BOOL)manifest token:(NSString *)token resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [self performSample:raw manifest:manifest token:token blockedBase:@"" resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(sampleCancelableWithOrigin:(NSString *)raw manifest:(BOOL)manifest token:(NSString *)token blockedBase:(NSString *)blockedBase resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [self performSample:raw manifest:manifest token:token blockedBase:blockedBase resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(cancelSample:(NSString *)token) {
  OrionSampleTask *probe = nil;
  @synchronized(self) {
    probe = self.tasks[token];
    if (probe) {
      [self.tasks removeObjectForKey:token];
      if (probe.task) [self.tasksByIdentifier removeObjectForKey:@(probe.task.taskIdentifier)];
    }
  }
  [probe cancelProbeTask];
}

- (OrionSampleTask *)probeForTask:(NSURLSessionTask *)task {
  if (!task) return nil;
  @synchronized(self) {
    return self.tasksByIdentifier[@(task.taskIdentifier)];
  }
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
 completionHandler:(void (^)(NSURLRequest *))completionHandler {
  OrionSampleTask *probe = [self probeForTask:task];
  if (!probe) {
    completionHandler(nil);
    return;
  }
  [probe handleRedirect:response newRequest:request completionHandler:completionHandler];
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task
didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
  OrionSampleTask *probe = [self probeForTask:task];
  if (!probe) {
    completionHandler(NSURLSessionResponseCancel);
    return;
  }
  [probe handleResponse:response completionHandler:completionHandler];
}

- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
  OrionSampleTask *probe = [self probeForTask:task];
  if (probe) [probe handleData:data forTask:task];
}

- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
  OrionSampleTask *probe = [self probeForTask:task];
  if (probe) [probe finish:error];
}

- (void)invalidate {
  NSArray<OrionSampleTask *> *active = nil;
  NSURLSession *session = nil;
  @synchronized(self) {
    active = self.tasks.allValues;
    [self.tasks removeAllObjects];
    [self.tasksByIdentifier removeAllObjects];
    session = self.sharedSession;
    self.sharedSession = nil;
    self.delegateQueue = nil;
  }
  for (OrionSampleTask *probe in active) [probe cancelProbeTask];
  [session invalidateAndCancel];
}

- (void)dealloc {
  for (OrionSampleTask *probe in _tasks.allValues) [probe cancelProbeTask];
  [_sharedSession invalidateAndCancel];
}

- (void)performSample:(NSString *)raw manifest:(BOOL)manifest token:(NSString *)token blockedBase:(NSString *)blockedBase resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject {
  NSURL *blockedOrigin = OrionNormalizedBlockedOrigin(blockedBase);
  NSURL *url = [NSURL URLWithString:raw];
  if (!OrionPublicDirectURL(url, blockedOrigin)) {
    reject(@"DIRECT_URL", @"Unsupported direct HTTPS URL", nil);
    return;
  }
  OrionSampleTask *probe = [OrionSampleTask new];
  probe.blockedOrigin = blockedOrigin;
  @synchronized(self) {
    if (!self.tasks) self.tasks = [NSMutableDictionary new];
    if (!self.tasksByIdentifier) self.tasksByIdentifier = [NSMutableDictionary new];
    if (!token.length || self.tasks[token]) {
      reject(@"DIRECT_TOKEN", @"Invalid probe token", nil);
      return;
    }
    if (!self.sharedSession) {
      NSURLSessionConfiguration *config = [NSURLSessionConfiguration ephemeralSessionConfiguration];
      config.HTTPCookieStorage = nil;
      config.HTTPShouldSetCookies = NO;
      config.URLCredentialStorage = nil;
      config.URLCache = nil;
      config.requestCachePolicy = NSURLRequestReloadIgnoringLocalCacheData;
      config.timeoutIntervalForRequest = 5;
      config.timeoutIntervalForResource = 7;
      config.HTTPMaximumConnectionsPerHost = 2;
      NSOperationQueue *queue = [NSOperationQueue new];
      queue.maxConcurrentOperationCount = 2;
      self.delegateQueue = queue;
      self.sharedSession = [NSURLSession sessionWithConfiguration:config delegate:self delegateQueue:queue];
    }

    probe.manifest = manifest;
    probe.limit = manifest ? 256 * 1024 : 196 * 1024;
    probe.bytes = [NSMutableData data];
    NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url];
    request.HTTPShouldHandleCookies = NO;
    [request setValue:@"identity" forHTTPHeaderField:@"Accept-Encoding"];
    if (!manifest) [request setValue:@"bytes=0-200703" forHTTPHeaderField:@"Range"];
    probe.start = CACurrentMediaTime();

    NSURLSessionDataTask *task = [self.sharedSession dataTaskWithRequest:request];
    NSNumber *taskKey = @(task.taskIdentifier);
    __weak OrionDirectProbe *weakSelf = self;
    void (^cleanup)(void) = ^{
      OrionDirectProbe *owner = weakSelf;
      if (owner) {
        @synchronized(owner) {
          [owner.tasks removeObjectForKey:token];
          [owner.tasksByIdentifier removeObjectForKey:taskKey];
        }
      }
    };
    probe.resolve = ^(id value) {
      cleanup();
      resolve(value);
    };
    probe.reject = ^(NSString *code, NSString *message, NSError *error) {
      cleanup();
      reject(code, message, error);
    };
    probe.task = task;
    self.tasks[token] = probe;
    self.tasksByIdentifier[taskKey] = probe;
    [task resume];
  }
}
@end
