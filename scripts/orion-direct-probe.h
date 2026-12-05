// Included by the tvOS native-project patch, never by the Android build.
#import <React/RCTBridgeModule.h>
#import <Foundation/Foundation.h>
#import <QuartzCore/QuartzCore.h>

static BOOL OrionPublicDirectURL(NSURL *url) {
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
  if (![url.scheme.lowercaseString isEqualToString:@"https"] || !host.length ||
      url.user.length || url.password.length || url.fragment.length ||
      (url.port && url.port.integerValue != 443) || ![host containsString:@"."] ||
      [host hasSuffix:@".local"] || [host hasSuffix:@".localhost"] ||
      [host hasSuffix:@".internal"] || [host hasSuffix:@".lan"] ||
      [host hasSuffix:@".home.arpa"] || [host hasSuffix:@".localdomain"] ||
      [host hasSuffix:@".intranet"] || [host hasSuffix:@".private"] || [host hasSuffix:@".corp"] ||
      [host hasSuffix:@"."] || [host containsString:@":"] ||
      [host rangeOfString:@"^[0-9.]+$" options:NSRegularExpressionSearch].location != NSNotFound ||
      [host rangeOfString:@"\\.[0-9]+$" options:NSRegularExpressionSearch].location != NSNotFound ||
      [host rangeOfString:@"(^|\\.)0x[0-9a-f]+($|\\.)" options:NSRegularExpressionSearch].location != NSNotFound ||
      [url.path isEqualToString:@"/orion"] || [url.path hasPrefix:@"/orion/"] ||
      [@[@"/orion/api/play", @"/media-proxy"] containsObject:url.path]) return NO;
  return YES;
}

@interface OrionSampleTask : NSObject
@property(nonatomic,strong) NSURLSessionDataTask *task;
@property(nonatomic,strong) NSMutableData *bytes;
@property(nonatomic,strong) NSURL *finalURL;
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
      !self.bytes.length || (self.manifest && self.capped)) {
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
  if (++self.redirects > 3 || !OrionPublicDirectURL(request.URL) ||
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
  completionHandler(self.status >= 200 && self.status < 300 && OrionPublicDirectURL(response.URL)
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
- (void)performSample:(NSString *)raw manifest:(BOOL)manifest token:(NSString *)token resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject;
@end

@implementation OrionDirectProbe
RCT_EXPORT_MODULE(OrionDirectProbe)
+ (BOOL)requiresMainQueueSetup { return NO; }

RCT_EXPORT_METHOD(sample:(NSString *)raw manifest:(BOOL)manifest
  resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [self performSample:raw manifest:manifest token:NSUUID.UUID.UUIDString resolver:resolve rejecter:reject];
}

RCT_EXPORT_METHOD(sampleCancelable:(NSString *)raw manifest:(BOOL)manifest token:(NSString *)token resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [self performSample:raw manifest:manifest token:token resolver:resolve rejecter:reject];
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

- (void)performSample:(NSString *)raw manifest:(BOOL)manifest token:(NSString *)token resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject {
  NSURL *url = [NSURL URLWithString:raw];
  if (!OrionPublicDirectURL(url)) {
    reject(@"DIRECT_URL", @"Unsupported direct HTTPS URL", nil);
    return;
  }
  OrionSampleTask *probe = [OrionSampleTask new];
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
