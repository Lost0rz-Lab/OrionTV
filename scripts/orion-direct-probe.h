// Included by the tvOS native-project patch, never by the Android build.
#import <React/RCTBridgeModule.h>
#import <Foundation/Foundation.h>
#import <QuartzCore/QuartzCore.h>

static BOOL OrionPublicDirectURL(NSURL *url) {
  NSString *host = url.host.lowercaseString;
#if TARGET_OS_SIMULATOR
  NSURL *fixture=[NSURL URLWithString:NSProcessInfo.processInfo.environment[@"ORION_HOME_FIXTURE_BASE"] ?: @""];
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
      [host hasSuffix:@"."] || [host containsString:@":"] ||
      [host rangeOfString:@"^[0-9.]+$" options:NSRegularExpressionSearch].location != NSNotFound ||
      [@[@"/orion/api/play", @"/media-proxy"] containsObject:url.path]) return NO;
  return YES;
}

@interface OrionSampleTask : NSObject <NSURLSessionDataDelegate>
@property(nonatomic,strong) NSURLSession *session;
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
@property(nonatomic,assign) CFTimeInterval headers;
@property(nonatomic,assign) NSInteger status;
- (void)cancelProbeTask;
@end

@implementation OrionSampleTask
- (void)finish:(NSError *)error {
  @synchronized(self) {
    if (self.finished) return;
    self.finished=YES;
  }
  const double elapsed=MAX(1,(CACurrentMediaTime()-self.start)*1000);
  if ((error && !self.capped) || self.status<200 || self.status>=300 ||
      !self.bytes.length || (self.manifest && self.capped)) {
    self.reject(@"DIRECT_PROBE", @"Direct sample unavailable", error);
  } else {
    NSMutableDictionary *result=[@{@"bytes":@(self.bytes.length),@"elapsedMs":@(elapsed),
      @"responseMs":@(MAX(1,self.headers)),@"url":self.finalURL.absoluteString ?: @""} mutableCopy];
    if (self.manifest) {
      NSString *text=[[NSString alloc] initWithData:self.bytes encoding:NSUTF8StringEncoding];
      if (!text) { self.reject(@"DIRECT_PROBE", @"Invalid playlist", nil); [self.session finishTasksAndInvalidate]; return; }
      result[@"text"]=text;
    }
    self.resolve(result);
  }
  [self.session finishTasksAndInvalidate];
}
- (void)cancelProbeTask {
  [self finish:[NSError errorWithDomain:NSURLErrorDomain code:NSURLErrorCancelled userInfo:nil]];
  [self.task cancel];
  [self.session invalidateAndCancel];
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request
 completionHandler:(void (^)(NSURLRequest *))completionHandler {
  if (++self.redirects>3 || !OrionPublicDirectURL(request.URL)) { completionHandler(nil); return; }
  NSMutableURLRequest *next=[request mutableCopy];
  next.HTTPShouldHandleCookies=NO;
  [next setValue:nil forHTTPHeaderField:@"Cookie"];
  [next setValue:nil forHTTPHeaderField:@"Authorization"];
  completionHandler(next);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task
didReceiveResponse:(NSURLResponse *)response completionHandler:(void (^)(NSURLSessionResponseDisposition))completionHandler {
  self.status=[(NSHTTPURLResponse *)response statusCode];
  self.finalURL=response.URL;
  self.headers=(CACurrentMediaTime()-self.start)*1000;
  completionHandler(self.status>=200 && self.status<300 && OrionPublicDirectURL(response.URL)
    ? NSURLSessionResponseAllow : NSURLSessionResponseCancel);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
  NSUInteger remaining=self.limit-self.bytes.length;
  if (data.length>remaining) {
    if(remaining)[self.bytes appendData:[data subdataWithRange:NSMakeRange(0,remaining)]];
    self.capped=YES;
    [task cancel];
  } else {
    [self.bytes appendData:data];
    if (!self.manifest && self.bytes.length>=self.limit) { self.capped=YES; [task cancel]; }
  }
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
  [self finish:error];
}
@end

@interface OrionDirectProbe : NSObject <RCTBridgeModule>
@property(nonatomic,strong) NSMutableDictionary<NSString *,OrionSampleTask *> *tasks;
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
  OrionSampleTask *probe=nil;
  @synchronized(self) {
    probe=self.tasks[token];
    if(probe)[self.tasks removeObjectForKey:token];
  }
  [probe cancelProbeTask];
}
- (void)invalidate {
  NSArray<OrionSampleTask *> *active=nil;
  @synchronized(self) {
    active=self.tasks.allValues;
    [self.tasks removeAllObjects];
  }
  for (OrionSampleTask *probe in active) [probe cancelProbeTask];
}
- (void)dealloc {
  for (OrionSampleTask *probe in _tasks.allValues) [probe cancelProbeTask];
}
- (void)performSample:(NSString *)raw manifest:(BOOL)manifest token:(NSString *)token resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject {
  NSURL *url=[NSURL URLWithString:raw];
  if (!OrionPublicDirectURL(url)) { reject(@"DIRECT_URL",@"Unsupported direct HTTPS URL",nil); return; }
  OrionSampleTask *probe=[OrionSampleTask new];
  @synchronized(self) {
  if(!self.tasks)self.tasks=[NSMutableDictionary new];
  if(!token.length||self.tasks[token]){reject(@"DIRECT_TOKEN",@"Invalid probe token",nil);return;}
  __weak OrionDirectProbe *weakSelf=self;
  void (^cleanup)(void)=^{ OrionDirectProbe *owner=weakSelf; if(owner) @synchronized(owner){[owner.tasks removeObjectForKey:token];} };
  probe.resolve=^(id value){cleanup();resolve(value);}; probe.reject=^(NSString *code,NSString *message,NSError *error){cleanup();reject(code,message,error);}; probe.manifest=manifest;
  probe.limit=manifest?256*1024:196*1024;
  probe.bytes=[NSMutableData data];
  NSURLSessionConfiguration *config=[NSURLSessionConfiguration ephemeralSessionConfiguration];
  config.HTTPCookieStorage=nil; config.HTTPShouldSetCookies=NO; config.URLCredentialStorage=nil;
  config.URLCache=nil; config.requestCachePolicy=NSURLRequestReloadIgnoringLocalCacheData;
  config.timeoutIntervalForRequest=5; config.timeoutIntervalForResource=7;
  config.HTTPMaximumConnectionsPerHost=1;
  NSOperationQueue *queue=[NSOperationQueue new];queue.maxConcurrentOperationCount=1;
  probe.session=[NSURLSession sessionWithConfiguration:config delegate:probe delegateQueue:queue];
  NSMutableURLRequest *request=[NSMutableURLRequest requestWithURL:url];
  request.HTTPShouldHandleCookies=NO;
  [request setValue:@"identity" forHTTPHeaderField:@"Accept-Encoding"];
  if(!manifest)[request setValue:@"bytes=0-200703" forHTTPHeaderField:@"Range"];
  probe.start=CACurrentMediaTime();
  NSURLSessionDataTask *task=[probe.session dataTaskWithRequest:request];
  probe.task=task;
  self.tasks[token]=probe;
  [task resume];
  }
}
@end
