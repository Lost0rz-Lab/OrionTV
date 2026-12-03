#!/usr/bin/env python3
"""Version-scoped tvOS 27 scene bridge for the locked Expo 51/RN 0.74 stack.

Run after clean Expo prebuild, before CocoaPods. Never patch Android or iOS.
The React/Expo delegate still creates the bridge, root view and controller once.
The scene owns the actual UIWindow and attaches that existing controller.
"""
import json
from pathlib import Path
import plistlib

rn = Path("node_modules/react-native")
assert json.loads((rn / "package.json").read_text())["version"] == "0.74.2-0"
native = Path("ios/OrionTV")
delegate = native / "AppDelegate.mm"
plist = native / "Info.plist"
rn_delegate = rn / "Libraries/AppDelegate/RCTAppDelegate.mm"

def once(text, old, new):
    if text.count(old) != 1:
        raise RuntimeError("Unexpected locked native source: " + old[:100])
    return text.replace(old, new, 1)

source = rn_delegate.read_text()
# Retain the native setup and Expo customizations, but never create a legacy
# UIWindow for tvOS. The application-level root controller survives reconnect.
source = once(source,
    "  self.window = [[UIWindow alloc] initWithFrame:[UIScreen mainScreen].bounds];",
    "#if !TARGET_OS_TV\n  self.window = [[UIWindow alloc] initWithFrame:[UIScreen mainScreen].bounds];\n#endif")
source = once(source,
    "  self.window.rootViewController = rootViewController;",
    "#if TARGET_OS_TV\n"
    "  objc_setAssociatedObject(self, @selector(orionAttachWindowScene:), rootViewController, OBJC_ASSOCIATION_RETAIN_NONATOMIC);\n"
    "#else\n  self.window.rootViewController = rootViewController;\n#endif")
source = once(source,
    "  self.window.windowScene.delegate = self;\n  [self.window makeKeyAndVisible];",
    "#if !TARGET_OS_TV\n  self.window.windowScene.delegate = self;\n  [self.window makeKeyAndVisible];\n#endif")
source = once(source,
    "- (void)applicationDidEnterBackground:(UIApplication *)application",
    """#if TARGET_OS_TV
- (UIWindow *)orionAttachWindowScene:(UIWindowScene *)scene
{
  UIViewController *controller = objc_getAssociatedObject(self, @selector(orionAttachWindowScene:));
  NSAssert(controller != nil, @"OrionTV root controller was not initialized");
  if (self.window.windowScene == scene) {
    return self.window;
  }
  self.window.rootViewController = nil;
  self.window = [[UIWindow alloc] initWithWindowScene:scene];
  self.window.rootViewController = controller;
  [self.window makeKeyAndVisible];
  NSLog(@"OrionTV UIScene window attached");
  return self.window;
}
#endif

- (void)applicationDidEnterBackground:(UIApplication *)application""")

app = delegate.read_text()
app = once(app, "@implementation AppDelegate", """#if TARGET_OS_TV
#import <React/RCTBridgeModule.h>

@interface OrionSessionCookies : NSObject <RCTBridgeModule, NSURLSessionTaskDelegate>
@end

@implementation OrionSessionCookies
RCT_EXPORT_MODULE(OrionSessionCookies)
+ (BOOL)requiresMainQueueSetup { return NO; }

// Never follow redirects carrying an authentication request or cookie.
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task
    willPerformHTTPRedirection:(NSHTTPURLResponse *)response
    newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completionHandler
{
  completionHandler(nil);
}

RCT_EXPORT_METHOD(requestJSON:(NSString *)baseURL
                  path:(NSString *)path
                  method:(NSString *)method
                  body:(NSString *)body
                  cookie:(NSString *)cookie
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  NSURLComponents *base = [NSURLComponents componentsWithString:baseURL];
  NSURLComponents *target = [NSURLComponents componentsWithString:[baseURL stringByAppendingString:path]];
  if (![base.scheme.lowercaseString isEqualToString:@"https"] || !base.host.length ||
      base.user.length || base.password.length || base.query || base.fragment ||
      ![base.path isEqualToString:@"/orion"] || ![path hasPrefix:@"/api/"] ||
      ![target.host.lowercaseString isEqualToString:base.host.lowercaseString] ||
      ![target.scheme isEqualToString:base.scheme] ||
      !((target.port == base.port) || [target.port isEqual:base.port]) ||
      ![target.path hasPrefix:@"/orion/api/"] || target.fragment ||
      ![@[@"GET", @"POST", @"DELETE", @"HEAD", @"PUT"] containsObject:method]) {
    reject(@"ORION_URL", @"Invalid LibreTV API destination", nil);
    return;
  }
  NSURLComponents *origin = [base copy];
  origin.path = @"";
  NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:target.URL];
  request.HTTPMethod = method;
  request.timeoutInterval = 15;
  request.HTTPShouldHandleCookies = NO;
  [request setValue:@"OrionTV/1.3.14" forHTTPHeaderField:@"User-Agent"];
  [request setValue:origin.string forHTTPHeaderField:@"Origin"];
  [request setValue:@"application/json" forHTTPHeaderField:@"Accept"];
  if (body.length) {
    [request setValue:@"application/json" forHTTPHeaderField:@"Content-Type"];
    request.HTTPBody = [body dataUsingEncoding:NSUTF8StringEncoding];
  }
  if (cookie.length && ![target.path isEqualToString:@"/orion/api/login"] &&
      ![target.path isEqualToString:@"/orion/api/server-config"]) {
    if ([cookie rangeOfString:@"^__Host-lt_session=[A-Za-z0-9_.-]+$" options:NSRegularExpressionSearch].location == NSNotFound) {
      reject(@"ORION_COOKIE", @"Invalid session cookie format", nil);
      return;
    }
    [request setValue:cookie forHTTPHeaderField:@"Cookie"];
  }
  NSURLSessionConfiguration *config = [NSURLSessionConfiguration ephemeralSessionConfiguration];
  config.HTTPCookieStorage = nil;
  config.HTTPShouldSetCookies = NO;
  config.timeoutIntervalForRequest = 15;
  config.timeoutIntervalForResource = 20;
  NSURLSession *session = [NSURLSession sessionWithConfiguration:config delegate:self delegateQueue:nil];
  NSURLSessionDataTask *task = [session dataTaskWithRequest:request
    completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
      [session finishTasksAndInvalidate];
      if (error || ![response isKindOfClass:[NSHTTPURLResponse class]]) {
        reject(@"ORION_NETWORK", @"LibreTV native network request failed", nil);
        return;
      }
      NSHTTPURLResponse *http = (NSHTTPURLResponse *)response;
      NSString *setCookie = @"";
      if ([target.path isEqualToString:@"/orion/api/login"] && http.statusCode == 200) {
        for (NSHTTPCookie *received in [NSHTTPCookie cookiesWithResponseHeaderFields:http.allHeaderFields forURL:target.URL]) {
          if ([received.name isEqualToString:@"__Host-lt_session"] && received.isSecure &&
              [received.path isEqualToString:@"/"] &&
              [received.domain.lowercaseString isEqualToString:base.host.lowercaseString] &&
              received.value.length && received.value.length <= 2048 &&
              [received.value rangeOfString:@"^[A-Za-z0-9_.-]+$" options:NSRegularExpressionSearch].location != NSNotFound) {
            setCookie = [@"__Host-lt_session=" stringByAppendingString:received.value];
            break;
          }
        }
      }
      NSString *text = data ? [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding] : @"";
      // Status and body are returned only to the app; never log headers or credentials.
      resolve(@{@"status": @(http.statusCode), @"body": text ?: @"", @"sessionCookie": setCookie});
    }];
  [task resume];
}

RCT_EXPORT_METHOD(writeSessionCookie:(NSString *)baseURL
                  cookie:(NSString *)cookie
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  NSURLComponents *base = [NSURLComponents componentsWithString:baseURL];
  if (![base.scheme.lowercaseString isEqualToString:@"https"] || !base.host.length ||
      base.user.length || base.password.length || base.query || base.fragment ||
      ![base.path isEqualToString:@"/orion"] ||
      (cookie.length && [cookie rangeOfString:@"^__Host-lt_session=[A-Za-z0-9_.-]+$" options:NSRegularExpressionSearch].location == NSNotFound)) {
    reject(@"ORION_COOKIE", @"Invalid session cookie destination or format", nil);
    return;
  }
  base.path = @"/orion/api/session";
  NSHTTPCookieStorage *storage = [NSHTTPCookieStorage sharedHTTPCookieStorage];
  for (NSHTTPCookie *old in [storage cookiesForURL:base.URL]) {
    if ([old.name isEqualToString:@"__Host-lt_session"] &&
        [old.domain.lowercaseString isEqualToString:base.host.lowercaseString] &&
        [old.path isEqualToString:@"/"]) [storage deleteCookie:old];
  }
  if (cookie.length) {
    NSString *header = [cookie stringByAppendingString:@"; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax"];
    for (NSHTTPCookie *entry in [NSHTTPCookie cookiesWithResponseHeaderFields:@{@"Set-Cookie":header} forURL:base.URL]) {
      if ([entry.name isEqualToString:@"__Host-lt_session"] && entry.isSecure &&
          [entry.domain.lowercaseString isEqualToString:base.host.lowercaseString] &&
          [entry.path isEqualToString:@"/"]) [storage setCookie:entry];
    }
  }
  resolve(@YES);
}

RCT_EXPORT_METHOD(readSessionCookie:(NSString *)baseURL
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  NSURLComponents *parts = [NSURLComponents componentsWithString:baseURL];
  if (![parts.scheme.lowercaseString isEqualToString:@"https"] ||
      parts.host.length == 0 || parts.user.length || parts.password.length ||
      ![parts.path isEqualToString:@"/orion"]) {
    resolve([NSNull null]);
    return;
  }
  parts.path = @"/orion/api/session";
  parts.query = nil;
  parts.fragment = nil;
  NSArray<NSHTTPCookie *> *cookies =
      [[NSHTTPCookieStorage sharedHTTPCookieStorage] cookiesForURL:parts.URL];
  for (NSHTTPCookie *cookie in cookies) {
    if ([cookie.name isEqualToString:@"__Host-lt_session"] &&
        cookie.isSecure && [cookie.path isEqualToString:@"/"] &&
        [cookie.domain.lowercaseString isEqualToString:parts.host.lowercaseString] &&
        (!cookie.expiresDate || [cookie.expiresDate timeIntervalSinceNow] > 0)) {
      resolve(cookie.value);
      return;
    }
  }
  resolve([NSNull null]);
}
@end

@interface RCTAppDelegate (OrionTVScene)
- (UIWindow *)orionAttachWindowScene:(UIWindowScene *)scene;
@end

@interface OrionTVSceneDelegate : UIResponder <UIWindowSceneDelegate>
@property(nonatomic, strong) UIWindow *window;
@end

@implementation OrionTVSceneDelegate
- (void)scene:(UIScene *)scene willConnectToSession:(UISceneSession *)session
      options:(UISceneConnectionOptions *)connectionOptions
{
  if (![scene isKindOfClass:[UIWindowScene class]]) {
    return;
  }
  AppDelegate *appDelegate = (AppDelegate *)UIApplication.sharedApplication.delegate;
  self.window = [appDelegate orionAttachWindowScene:(UIWindowScene *)scene];
}

- (void)scene:(UIScene *)scene openURLContexts:(NSSet<UIOpenURLContext *> *)URLContexts
{
  AppDelegate *appDelegate = (AppDelegate *)UIApplication.sharedApplication.delegate;
  for (UIOpenURLContext *context in URLContexts) {
    [appDelegate application:UIApplication.sharedApplication openURL:context.URL options:@{}];
  }
}
@end
#endif

@implementation AppDelegate""")
data = plistlib.loads(plist.read_bytes())
assert "UIApplicationSceneManifest" not in data, "Native template already declares scenes"
data["UIApplicationSceneManifest"] = {
    "UIApplicationSupportsMultipleScenes": False,
    "UISceneConfigurations": {
        "UIWindowSceneSessionRoleApplication": [{
            "UISceneConfigurationName": "OrionTV",
            "UISceneClassName": "UIWindowScene",
            "UISceneDelegateClassName": "OrionTVSceneDelegate",
        }]
    },
}
rn_delegate.write_text(source)
delegate.write_text(app)
plist.write_bytes(plistlib.dumps(data, sort_keys=False))
print("TVOS_SCENE_BRIDGE=APPLIED")
