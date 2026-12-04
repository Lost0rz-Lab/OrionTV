#pragma once
#import <React/RCTBridgeModule.h>
#import <React/RCTBridge.h>
#import <React/RCTUIManager.h>
#import <UIKit/UIKit.h>
#import <QuartzCore/QuartzCore.h>

// Sample only an already-rendered RN image view. No network, cookies, files or screen capture.
@interface OrionArtworkPalette : NSObject <RCTBridgeModule>
@property (nonatomic, weak) RCTBridge *bridge;
@end
@implementation OrionArtworkPalette
@synthesize bridge = _bridge;
RCT_EXPORT_MODULE(OrionArtworkPalette)
+ (BOOL)requiresMainQueueSetup { return NO; }
RCT_EXPORT_METHOD(sampleImage:(nonnull NSNumber *)tag
                  resolver:(RCTPromiseResolveBlock)resolve
                  rejecter:(RCTPromiseRejectBlock)reject)
{
  dispatch_async(dispatch_get_main_queue(), ^{
    UIView *view = [self.bridge.uiManager viewForReactTag:tag];
    Class imageClass = NSClassFromString(@"RCTImageView");
    if (!imageClass || ![view isKindOfClass:imageClass] || !view.window ||
        view.bounds.size.width < 1 || view.bounds.size.height < 1) {
      resolve(@[]); return;
    }
    const size_t side = 24;
    uint8_t pixels[24 * 24 * 4] = {};
    CGColorSpaceRef cs = CGColorSpaceCreateDeviceRGB();
    CGContextRef ctx = CGBitmapContextCreate(pixels, side, side, 8, side * 4, cs,
        kCGImageAlphaPremultipliedLast | kCGBitmapByteOrder32Big);
    CGColorSpaceRelease(cs);
    if (!ctx) { resolve(@[]); return; }
    CGContextScaleCTM(ctx, side / view.bounds.size.width, side / view.bounds.size.height);
    [view.layer renderInContext:ctx];
    CGContextRelease(ctx);
    NSMutableArray *out = [NSMutableArray arrayWithCapacity:sizeof(pixels)];
    for (size_t i = 0; i < sizeof(pixels); i++) [out addObject:@(pixels[i])];
    resolve(out);
  });
}
@end
