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

@interface OrionSessionCookies : NSObject <RCTBridgeModule>
@end

@implementation OrionSessionCookies
RCT_EXPORT_MODULE(OrionSessionCookies)
+ (BOOL)requiresMainQueueSetup { return NO; }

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
