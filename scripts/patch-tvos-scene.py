#!/usr/bin/env python3
"""Version-scoped tvOS 27 scene bridge for the locked Expo 51/RN 0.74 stack.

Run after clean Expo prebuild, before CocoaPods. Never patch Android or iOS.
Idempotent across both node_modules and ios/OrionTV so local repeat builds work.
The React/Expo delegate still creates the bridge, root view and controller once.
The scene owns the actual UIWindow and attaches that existing controller.
"""
import json
from pathlib import Path
import plistlib
import re
import runpy

root = Path(__file__).resolve().parent.parent
pkg_version = json.loads((root / "package.json").read_text())["version"]
app_json_version = json.loads((root / "app.json").read_text())["expo"].get("version", pkg_version)
assert pkg_version == app_json_version, f"Version mismatch: package.json={pkg_version} vs app.json={app_json_version}"
app_version = pkg_version

rn = root / "node_modules/react-native"
assert json.loads((rn / "package.json").read_text())["version"] == "0.74.2-0"
native = root / "ios/OrionTV"
delegate = native / "AppDelegate.mm"
plist = native / "Info.plist"
rn_delegate = rn / "Libraries/AppDelegate/RCTAppDelegate.mm"


def patch_once(text, old, new, marker=None):
    check = marker if marker is not None else new
    if check in text:
        return text
    if text.count(old) != 1:
        raise RuntimeError("Unexpected locked native source: " + old[:100])
    return text.replace(old, new, 1)


source = rn_delegate.read_text()
# Retain the native setup and Expo customizations, but never create a legacy
# UIWindow for tvOS. The application-level root controller survives reconnect.
source = patch_once(
    source,
    "  self.window = [[UIWindow alloc] initWithFrame:[UIScreen mainScreen].bounds];",
    "#if !TARGET_OS_TV\n  self.window = [[UIWindow alloc] initWithFrame:[UIScreen mainScreen].bounds];\n#endif",
)
source = patch_once(
    source,
    "  self.window.rootViewController = rootViewController;",
    "#if TARGET_OS_TV\n"
    "  objc_setAssociatedObject(self, @selector(orionAttachWindowScene:), rootViewController, OBJC_ASSOCIATION_RETAIN_NONATOMIC);\n"
    "#else\n  self.window.rootViewController = rootViewController;\n#endif",
)
source = patch_once(
    source,
    "  self.window.windowScene.delegate = self;\n  [self.window makeKeyAndVisible];",
    "#if !TARGET_OS_TV\n  self.window.windowScene.delegate = self;\n  [self.window makeKeyAndVisible];\n#endif",
)
source = patch_once(
    source,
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

- (void)applicationDidEnterBackground:(UIApplication *)application""",
    marker="- (UIWindow *)orionAttachWindowScene:(UIWindowScene *)scene",
)

# The locked Expo AV implementation supplies all shared cookies and arbitrary HTTP
# headers to AVURLAsset. For the LibreTV adapter, use the public scoped cookie
# option instead of an unscoped Cookie header, including HLS child requests.
expo_av = root / "node_modules/expo-av"
assert json.loads((expo_av / "package.json").read_text())["version"] == "14.0.7"
av_dir = expo_av / "ios/EXAV"
media_header = r"""#pragma once
#import <AVFoundation/AVFoundation.h>

static inline NSDictionary *OrionMediaAssetOptions(NSURL *url, NSDictionary *originalHeaders)
{
  NSDictionary *headers = originalHeaders ?: @{};
  NSArray *allCookies = [[NSHTTPCookieStorage sharedHTTPCookieStorage] cookies] ?: @[];
  NSString *identity = nil;
  NSString *cookie = nil;
  NSMutableDictionary *scopedHeaders = [headers mutableCopy];
  for (NSString *key in headers) {
    if ([key caseInsensitiveCompare:@"User-Agent"] == NSOrderedSame) identity = headers[key];
    if ([key caseInsensitiveCompare:@"Cookie"] == NSOrderedSame) {
      cookie = headers[key];
      [scopedHeaders removeObjectForKey:key];
    }
  }
  if (![identity isKindOfClass:[NSString class]] || ![identity hasPrefix:@"OrionTV/"])
    return @{ AVURLAssetHTTPCookiesKey: allCookies, @"AVURLAssetHTTPHeaderFieldsKey": headers };

  NSArray *scopedCookies = @[];
  if ([url.scheme.lowercaseString isEqualToString:@"https"] && url.host.length &&
      !url.user.length && !url.password.length &&
      [@[@"/orion/api/play", @"/media-proxy"] containsObject:url.path] &&
      [cookie isKindOfClass:[NSString class]] &&
      [cookie rangeOfString:@"^__Host-lt_session=[A-Za-z0-9_.-]+$" options:NSRegularExpressionSearch].location != NSNotFound) {
    NSString *header = [cookie stringByAppendingString:@"; Path=/; Secure; HttpOnly; SameSite=Lax"];
    for (NSHTTPCookie *entry in [NSHTTPCookie cookiesWithResponseHeaderFields:@{@"Set-Cookie":header} forURL:url]) {
      if ([entry.name isEqualToString:@"__Host-lt_session"] && entry.isSecure &&
          [entry.path isEqualToString:@"/"] &&
          [entry.domain.lowercaseString isEqualToString:url.host.lowercaseString]) {
        scopedCookies = @[entry];
        break;
      }
    }
  }
  return @{ AVURLAssetHTTPCookiesKey: scopedCookies, @"AVURLAssetHTTPHeaderFieldsKey": scopedHeaders };
}
"""
(av_dir / "OrionMediaAuth.h").write_text(media_header)
(native / "OrionMediaAuth.h").write_text(media_header)
(native / "OrionDirectProbe.h").write_text((root / "scripts/orion-direct-probe.h").read_text())
av_player = av_dir / "EXAVPlayerData.m"
av_source = av_player.read_text()
av_source = patch_once(
    av_source,
    '  AVURLAsset *avAsset = [AVURLAsset URLAssetWithURL:assetUrl options:@{AVURLAssetHTTPCookiesKey : cookies, @"AVURLAssetHTTPHeaderFieldsKey": _headers}];',
    """#if TARGET_OS_TV
  AVURLAsset *avAsset = [AVURLAsset URLAssetWithURL:assetUrl options:OrionMediaAssetOptions(assetUrl, _headers)];
#else
  AVURLAsset *avAsset = [AVURLAsset URLAssetWithURL:assetUrl options:@{AVURLAssetHTTPCookiesKey : cookies, @"AVURLAssetHTTPHeaderFieldsKey": _headers}];
#endif""",
    marker="OrionMediaAssetOptions(assetUrl, _headers)",
)
if '#import "OrionMediaAuth.h"' not in av_source:
    av_source = '#import "OrionMediaAuth.h"\n' + av_source
av_player.write_text(av_source)

app = delegate.read_text()
bridge_block = """#if TARGET_OS_TV
#import <Security/Security.h>
#import <React/RCTBridgeModule.h>
#import "OrionMediaAuth.h"
#import "OrionDirectProbe.h"

@interface OrionNoRedirectDelegate : NSObject <NSURLSessionTaskDelegate>
@end
@implementation OrionNoRedirectDelegate
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))completionHandler { completionHandler(nil); }
@end
@interface OrionSessionCookies : NSObject <RCTBridgeModule, NSURLSessionTaskDelegate>
@property(nonatomic,strong) NSURLSession *apiSession;
@property(nonatomic,strong) NSMutableDictionary<NSString *,NSURLSessionDataTask *> *apiTasks;
- (void)performJSON:(NSString *)baseURL path:(NSString *)path method:(NSString *)method body:(NSString *)body cookie:(NSString *)cookie token:(NSString *)token resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject;
@end

@implementation OrionSessionCookies
RCT_EXPORT_MODULE(OrionSessionCookies)
+ (BOOL)requiresMainQueueSetup { return NO; }
#if TARGET_OS_SIMULATOR
- (NSDictionary *)constantsToExport
{
  NSString *raw = NSProcessInfo.processInfo.environment[@"ORION_HOME_FIXTURE_BASE"];
  NSURLComponents *parts = raw.length ? [NSURLComponents componentsWithString:raw] : nil;
  BOOL local = [parts.scheme isEqualToString:@"https"] &&
      [parts.host isEqualToString:@"127.0.0.1"] && parts.port != nil &&
      [parts.path isEqualToString:@"/orion"] && !parts.user && !parts.password &&
      !parts.query && !parts.fragment;
  return @{@"homeFixtureBase": local ? raw : @""};
}

RCT_EXPORT_METHOD(reportHomeLayout)
{
  if (![[self constantsToExport][@"homeFixtureBase"] length]) return;
  NSString *cache = NSSearchPathForDirectoriesInDomains(NSCachesDirectory, NSUserDomainMask, YES).firstObject;
  [@"PASS" writeToFile:[cache stringByAppendingPathComponent:@"orion-home-layout.txt"] atomically:YES encoding:NSUTF8StringEncoding error:nil];
}
#endif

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
  [self performJSON:baseURL path:path method:method body:body cookie:cookie token:NSUUID.UUID.UUIDString resolver:resolve rejecter:reject];
}
RCT_EXPORT_METHOD(requestJSONCancelable:(NSString *)baseURL path:(NSString *)path method:(NSString *)method body:(NSString *)body cookie:(NSString *)cookie token:(NSString *)token resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject) {
  [self performJSON:baseURL path:path method:method body:body cookie:cookie token:token resolver:resolve rejecter:reject];
}
RCT_EXPORT_METHOD(cancelJSON:(NSString *)token) {
  NSURLSessionDataTask *task = nil;
  @synchronized(self) {
    task = self.apiTasks[token];
    if (task) [self.apiTasks removeObjectForKey:token];
  }
  [task cancel];
}
- (void)invalidate {
  NSURLSession *session = nil;
  @synchronized(self) {
    session = self.apiSession;
    self.apiSession = nil;
    [self.apiTasks removeAllObjects];
  }
  [session invalidateAndCancel];
}
- (void)dealloc { [_apiSession invalidateAndCancel]; }
- (void)performJSON:(NSString *)baseURL path:(NSString *)path method:(NSString *)method body:(NSString *)body cookie:(NSString *)cookie token:(NSString *)token resolver:(RCTPromiseResolveBlock)resolve rejecter:(RCTPromiseRejectBlock)reject {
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
  [request setValue:@"OrionTV/__ORION_APP_VERSION__" forHTTPHeaderField:@"User-Agent"];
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
  @synchronized(self) {
  if (!self.apiSession) {
    NSURLSessionConfiguration *config = [NSURLSessionConfiguration ephemeralSessionConfiguration];
    config.HTTPCookieStorage = nil; config.HTTPShouldSetCookies = NO; config.URLCredentialStorage=nil; config.URLCache=nil;
    config.timeoutIntervalForRequest = 15; config.timeoutIntervalForResource = 20; config.HTTPMaximumConnectionsPerHost=4;
    self.apiSession = [NSURLSession sessionWithConfiguration:config delegate:[OrionNoRedirectDelegate new] delegateQueue:nil];
    self.apiTasks=[NSMutableDictionary new];
  }
  if (!token.length || self.apiTasks[token]) { reject(@"ORION_TOKEN",@"Invalid request token",nil); return; }
  __weak OrionSessionCookies *weakSelf=self;
  NSURLSessionDataTask *task = [self.apiSession dataTaskWithRequest:request
    completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
      OrionSessionCookies *owner=weakSelf;
      if(owner) @synchronized(owner) { [owner.apiTasks removeObjectForKey:token]; }
      if (error || ![response isKindOfClass:[NSHTTPURLResponse class]]) {
        if (error.code == NSURLErrorCancelled) {
          reject(@"ORION_CANCELLED", @"LibreTV native network request cancelled", error);
          return;
        }
        reject(@"ORION_NETWORK", @"LibreTV native network request failed", error);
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
  self.apiTasks[token]=task;
  [task resume];
  }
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
  NSHTTPCookie *replacement = nil;
  if (cookie.length) {
    NSString *header = [cookie stringByAppendingString:@"; Path=/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax"];
    for (NSHTTPCookie *entry in [NSHTTPCookie cookiesWithResponseHeaderFields:@{@"Set-Cookie":header} forURL:base.URL]) {
      if ([entry.name isEqualToString:@"__Host-lt_session"] && entry.isSecure &&
          [entry.domain.lowercaseString isEqualToString:base.host.lowercaseString] &&
          [entry.path isEqualToString:@"/"] &&
          [[@"__Host-lt_session=" stringByAppendingString:entry.value] isEqualToString:cookie]) {
        replacement = entry;
        break;
      }
    }
    if (!replacement) {
      reject(@"ORION_COOKIE", @"Session cookie could not be parsed", nil);
      return;
    }
  }
  for (NSHTTPCookie *old in [storage cookiesForURL:base.URL]) {
    if ([old.name isEqualToString:@"__Host-lt_session"] &&
        [old.domain.lowercaseString isEqualToString:base.host.lowercaseString] &&
        [old.path isEqualToString:@"/"]) [storage deleteCookie:old];
  }
  if (replacement) [storage setCookie:replacement];
  BOOL found = NO;
  BOOL matched = NO;
  for (NSHTTPCookie *entry in [storage cookiesForURL:base.URL]) {
    if ([entry.name isEqualToString:@"__Host-lt_session"] &&
        [entry.domain.lowercaseString isEqualToString:base.host.lowercaseString] &&
        [entry.path isEqualToString:@"/"]) {
      found = YES;
      if (entry.isSecure && [[@"__Host-lt_session=" stringByAppendingString:entry.value] isEqualToString:cookie]) matched = YES;
    }
  }
  if ((replacement && !matched) || (!replacement && found)) {
    reject(@"ORION_COOKIE_STORAGE", @"Session cookie storage readback failed", nil);
    return;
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

static BOOL OrionValidSecureKey(NSString *key)
{
  return [key isKindOfClass:[NSString class]] && key.length >= 10 && key.length <= 128 &&
      [key rangeOfString:@"^orion_sec_[A-Za-z0-9_.:-]+$" options:NSRegularExpressionSearch].location != NSNotFound;
}

static NSString *OrionCopySecureRandomHex(NSInteger count)
{
  if (count < 1 || count > 256) return nil;
  NSMutableData *buffer = [NSMutableData dataWithLength:(NSUInteger)count];
  if (!buffer) return nil;
  int rc = SecRandomCopyBytes(kSecRandomDefault, (size_t)count, buffer.mutableBytes);
  if (rc != errSecSuccess) {
    [buffer resetBytesInRange:NSMakeRange(0, buffer.length)];
    return nil;
  }
  const uint8_t *raw = (const uint8_t *)buffer.bytes;
  NSMutableString *hex = [NSMutableString stringWithCapacity:(NSUInteger)count * 2];
  for (NSInteger i = 0; i < count; i++) {
    [hex appendFormat:@"%02x", raw[i]];
  }
  [buffer resetBytesInRange:NSMakeRange(0, buffer.length)];
  return hex;
}

RCT_EXPORT_BLOCKING_SYNCHRONOUS_METHOD(NSString *, randomBytesHexSync:(nonnull NSNumber *)count)
{
  return OrionCopySecureRandomHex(count.integerValue);
}

RCT_EXPORT_METHOD(randomBytesHex:(NSInteger)count
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  NSString *hex = OrionCopySecureRandomHex(count);
  if (!hex.length) {
    reject(@"ORION_CSPRNG_FAILED", @"SecRandomCopyBytes failed", nil);
    return;
  }
  resolve(hex);
}

RCT_EXPORT_METHOD(readSecureItem:(NSString *)key
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  if (!OrionValidSecureKey(key)) {
    reject(@"ORION_SECURE_KEY", @"Invalid secure storage key", nil);
    return;
  }
  NSDictionary *query = @{
    (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService: @"com.oriontv.credentials.v1",
    (__bridge id)kSecAttrAccount: key,
    (__bridge id)kSecReturnData: @YES,
    (__bridge id)kSecMatchLimit: (__bridge id)kSecMatchLimitOne,
  };
  CFTypeRef item = NULL;
  OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &item);
  if (status == errSecItemNotFound) {
    resolve([NSNull null]);
    return;
  }
  if (status != errSecSuccess || !item) {
    reject(@"ORION_KEYCHAIN_READ", [NSString stringWithFormat:@"Keychain read failed (%d)", (int)status], nil);
    return;
  }
  NSData *data = (__bridge_transfer NSData *)item;
  NSString *value = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
  if (!value) {
    reject(@"ORION_KEYCHAIN_CORRUPT", @"Stored Keychain item is not valid UTF-8", nil);
    return;
  }
  resolve(value);
}

RCT_EXPORT_METHOD(writeSecureItem:(NSString *)key
                  value:(NSString *)value
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  if (!OrionValidSecureKey(key) || ![value isKindOfClass:[NSString class]] || value.length > 8192) {
    reject(@"ORION_SECURE_WRITE", @"Invalid secure storage item", nil);
    return;
  }
  NSData *encoded = [value dataUsingEncoding:NSUTF8StringEncoding];
  if (!encoded) {
    reject(@"ORION_SECURE_ENCODING", @"Invalid UTF-8 payload", nil);
    return;
  }
  NSDictionary *lookup = @{
    (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService: @"com.oriontv.credentials.v1",
    (__bridge id)kSecAttrAccount: key,
  };
  NSDictionary *attributes = @{
    (__bridge id)kSecValueData: encoded,
    (__bridge id)kSecAttrAccessible: (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly,
  };
  OSStatus status = SecItemUpdate((__bridge CFDictionaryRef)lookup, (__bridge CFDictionaryRef)attributes);
  if (status == errSecItemNotFound) {
    NSMutableDictionary *addQuery = [lookup mutableCopy];
    [addQuery addEntriesFromDictionary:attributes];
    status = SecItemAdd((__bridge CFDictionaryRef)addQuery, NULL);
  }
  if (status != errSecSuccess) {
    reject(@"ORION_KEYCHAIN_WRITE", [NSString stringWithFormat:@"Keychain write failed (%d)", (int)status], nil);
    return;
  }
  resolve(@YES);
}

RCT_EXPORT_METHOD(deleteSecureItem:(NSString *)key
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  if (!OrionValidSecureKey(key)) {
    reject(@"ORION_SECURE_KEY", @"Invalid secure storage key", nil);
    return;
  }
  NSDictionary *query = @{
    (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
    (__bridge id)kSecAttrService: @"com.oriontv.credentials.v1",
    (__bridge id)kSecAttrAccount: key,
  };
  OSStatus status = SecItemDelete((__bridge CFDictionaryRef)query);
  if (status != errSecSuccess && status != errSecItemNotFound) {
    reject(@"ORION_KEYCHAIN_DELETE", [NSString stringWithFormat:@"Keychain delete failed (%d)", (int)status], nil);
    return;
  }
  resolve(@YES);
}

#if TARGET_OS_SIMULATOR
// Drive AVPlayer through the same AVURLAsset options as the patched Expo AV.
static void OrionRunMediaFixture(NSString *base, NSString *cookie, void (^completion)(BOOL))
{
  dispatch_async(dispatch_get_main_queue(), ^{
    NSURL *url = [NSURL URLWithString:[base stringByAppendingString:@"/api/play"]];
    AVURLAsset *asset = [AVURLAsset URLAssetWithURL:url
      options:OrionMediaAssetOptions(url, @{@"User-Agent":@"OrionTV/__ORION_APP_VERSION__", @"Cookie":cookie})];
    AVPlayerItem *item = [AVPlayerItem playerItemWithAsset:asset];
    AVPlayer *player = [AVPlayer playerWithPlayerItem:item];
    player.muted = YES;
    [player play];
    dispatch_source_t timer = dispatch_source_create(DISPATCH_SOURCE_TYPE_TIMER, 0, 0, dispatch_get_main_queue());
    __block NSInteger ticks = 0;
    dispatch_source_set_timer(timer, dispatch_time(DISPATCH_TIME_NOW, 0), NSEC_PER_SEC / 4, NSEC_PER_SEC / 20);
    dispatch_source_set_event_handler(timer, ^{
      ticks++;
      BOOL played = CMTimeGetSeconds(player.currentTime) > 0.25;
      if (played || item.status == AVPlayerItemStatusFailed || player.error || ticks >= 120) {
        [player pause];
        dispatch_source_cancel(timer);
        dispatch_source_set_event_handler(timer, ^{});
        completion(played);
      }
    });
    dispatch_resume(timer);
  });
}

// CI-only integration probe. It uses the same exported native methods and a
// normal TLS connection to a loopback fixture; never accepts a real server or
// password. No TLS trust override is used and device builds omit this code.
- (void)runNativeAuthFixture:(NSString *)base
{
  NSURLComponents *parts = [NSURLComponents componentsWithString:base];
  if (![parts.host isEqualToString:@"127.0.0.1"] ||
      ![parts.scheme isEqualToString:@"https"] || ![parts.path isEqualToString:@"/orion"]) return;
  NSString *receipt = [NSHomeDirectory() stringByAppendingPathComponent:@"Library/Caches/orion-native-auth-test.txt"];
  void (^finish)(NSString *) = ^(NSString *result) {
    [result writeToFile:receipt atomically:YES encoding:NSUTF8StringEncoding error:NULL];
    NSLog(@"ORION_NATIVE_AUTH_TEST=%@", result);
  };
  RCTPromiseRejectBlock fail = ^(NSString *code, NSString *message, NSError *error) {
    finish([@"FAIL:" stringByAppendingString:code ?: @"UNKNOWN"]);
  };
  BOOL (^ok)(id, NSString *) = ^BOOL(id value, NSString *role) {
    if (![value isKindOfClass:[NSDictionary class]] || [value[@"status"] integerValue] != 200) return NO;
    NSData *data = [value[@"body"] dataUsingEncoding:NSUTF8StringEncoding];
    NSDictionary *body = data ? [NSJSONSerialization JSONObjectWithData:data options:0 error:NULL] : nil;
    return [body isKindOfClass:[NSDictionary class]] && [body[@"ok"] boolValue] && [body[@"role"] isEqualToString:role];
  };
  [self requestJSON:base path:@"/api/login" method:@"POST" body:@"{\\"password\\":\\"fixture-only\\"}" cookie:@""
    resolver:^(id login) {
      if (!ok(login, @"viewer") || ![login[@"sessionCookie"] isEqualToString:@"__Host-lt_session=fixture.valid"]) {
        finish(@"FAIL:LOGIN_OR_COOKIE"); return;
      }
      NSString *cookie = login[@"sessionCookie"];
      [self requestJSON:base path:@"/api/session" method:@"GET" body:@"" cookie:cookie resolver:^(id verified) {
        if (!ok(verified, @"viewer")) { finish(@"FAIL:SESSION"); return; }
        [self writeSessionCookie:base cookie:cookie resolver:^(id saved) {
          if (![saved boolValue]) { finish(@"FAIL:STORE"); return; }
          [self readSessionCookie:base resolver:^(id restored) {
            if (![restored isEqual:@"fixture.valid"]) { finish(@"FAIL:READBACK"); return; }
            [self requestJSON:base path:@"/api/session" method:@"GET" body:@"" cookie:[@"__Host-lt_session=" stringByAppendingString:restored] resolver:^(id resumed) {
              if (!ok(resumed, @"viewer")) { finish(@"FAIL:RESTORE"); return; }
              OrionRunMediaFixture(base, cookie, ^(BOOL played) {
                if (!played) { finish(@"FAIL:HLS_PLAYBACK"); return; }
              [self requestJSON:base path:@"/api/logout" method:@"POST" body:@"" cookie:cookie resolver:^(id loggedOut) {
                if ([loggedOut[@"status"] integerValue] != 200) { finish(@"FAIL:LOGOUT"); return; }
                [self writeSessionCookie:base cookie:@"" resolver:^(id cleared) {
                  if (![cleared boolValue]) { finish(@"FAIL:CLEAR"); return; }
                  [self readSessionCookie:base resolver:^(id absent) {
                    finish(absent == [NSNull null] ? @"PASS" : @"FAIL:COOKIE_REMAINS");
                  } rejecter:fail];
                } rejecter:fail];
              } rejecter:fail];
              });
            } rejecter:fail];
          } rejecter:fail];
        } rejecter:fail];
      } rejecter:fail];
    } rejecter:fail];
}
#endif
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
#if TARGET_OS_SIMULATOR
  NSString *fixtureBase = NSProcessInfo.processInfo.environment[@"ORION_NATIVE_AUTH_TEST_BASE"];
  if (fixtureBase.length) {
    static dispatch_once_t fixtureOnce;
    static OrionSessionCookies *fixtureProbe;
    dispatch_once(&fixtureOnce, ^{
      fixtureProbe = [OrionSessionCookies new];
      [fixtureProbe runNativeAuthFixture:fixtureBase];
    });
  }
#endif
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

@implementation AppDelegate""".replace("__ORION_APP_VERSION__", app_version)

if "@interface OrionSessionCookies" in app:
    if "randomBytesHexSync:" not in app or "ORION_KEYCHAIN_WRITE" not in app:
        app = re.sub(
            r"#if TARGET_OS_TV\n.*?\n#endif\n\n@implementation AppDelegate",
            lambda _m: bridge_block,
            app,
            count=1,
            flags=re.DOTALL,
        )
    app = re.sub(r'@"OrionTV/[0-9A-Za-z._-]+"', f'@"OrionTV/{app_version}"', app)
else:
    app = patch_once(app, "@implementation AppDelegate", bridge_block, marker="@interface OrionSessionCookies")

data = plistlib.loads(plist.read_bytes())
expected_manifest = {
    "UIApplicationSupportsMultipleScenes": False,
    "UISceneConfigurations": {
        "UIWindowSceneSessionRoleApplication": [{
            "UISceneConfigurationName": "OrionTV",
            "UISceneClassName": "UIWindowScene",
            "UISceneDelegateClassName": "OrionTVSceneDelegate",
        }]
    },
}
if "UIApplicationSceneManifest" in data and data["UIApplicationSceneManifest"] != expected_manifest:
    raise AssertionError("Native template declares conflicting UIApplicationSceneManifest")
data["UIApplicationSceneManifest"] = expected_manifest
rn_delegate.write_text(source)
delegate.write_text(app)
plist.write_bytes(plistlib.dumps(data, sort_keys=False))
print("TVOS_SCENE_BRIDGE=APPLIED")

runpy.run_path(str(root / "scripts/install-tvos-palette.py"), run_name="__main__")
