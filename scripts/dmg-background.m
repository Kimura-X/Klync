// Finder draws both real icons and labels. Allow extra background below the chart
// for windows with the optional path/status bars hidden.
#import <AppKit/AppKit.h>

enum { Height = 412 };

static NSColor *Color(unsigned rgb, CGFloat alpha) {
    return [NSColor colorWithSRGBRed:(rgb >> 16) / 255.0 green:((rgb >> 8) & 255) / 255.0
                               blue:(rgb & 255) / 255.0 alpha:alpha];
}

static void Line(NSPoint a, NSPoint b, NSColor *color, CGFloat width) {
    NSBezierPath *path = [NSBezierPath bezierPath];
    [path moveToPoint:a];
    [path lineToPoint:b];
    path.lineWidth = width;
    [color setStroke];
    [path stroke];
}

static void Center(NSString *text, CGFloat y, NSFont *font, NSColor *color) {
    NSDictionary *attrs = @{NSFontAttributeName:font, NSForegroundColorAttributeName:color};
    [text drawAtPoint:NSMakePoint((600 - [text sizeWithAttributes:attrs].width) / 2, y) withAttributes:attrs];
}

static void Glow(CGPoint center, CGFloat radius, unsigned rgb, CGFloat opacity) {
    NSGradient *gradient = [[NSGradient alloc] initWithStartingColor:Color(rgb,opacity) endingColor:Color(rgb,0)];
    [gradient drawFromCenter:center radius:0 toCenter:center radius:radius options:0];
}

static void Draw(void) {
    [Color(0x080f1c,1) setFill];
    NSRectFill(NSMakeRect(0,0,600,Height));
    Glow(NSMakePoint(320,-70), 375, 0x436484, .57);
    Glow(NSMakePoint(300,400), 275, 0x50e8c0, .18);
    for (CGFloat x=0; x<600; x+=37.5)
        Line(NSMakePoint(x,0),NSMakePoint(x,Height),Color(0x8db9f2,.055),.75);
    for (int y=0; y<Height; y+=32)
        Line(NSMakePoint(0,y),NSMakePoint(600,y),Color(0x8db9f2,.025+.055*y/Height),.75);

    Center(@"Klync", 28, [NSFont systemFontOfSize:31 weight:NSFontWeightBold],Color(0xf2f7fe,1));
    Center(@"将 Klync 拖到右侧的「应用程序」文件夹", 74,
           [NSFont systemFontOfSize:14 weight:NSFontWeightMedium],Color(0xbdccd8,1));

    // A quote trace becomes the drag arrow. Leave clear space around both captions.
    NSPoint trace[]={{226,165},{273,165},{283,158},{293,171},{310,152},{321,165},
                     {376,165},{366,155},{376,165},{366,175}};
    [NSGraphicsContext saveGraphicsState];
    CGContextRef ctx = NSGraphicsContext.currentContext.CGContext;
    CGContextAddLines(ctx,trace,sizeof(trace)/sizeof(trace[0]));
    CGContextSetLineWidth(ctx,2.3);
    CGContextSetLineJoin(ctx,kCGLineJoinRound);
    CGContextSetLineCap(ctx,kCGLineCapRound);
    CGContextReplacePathWithStrokedPath(ctx);
    CGContextClip(ctx);
    [[[NSGradient alloc] initWithStartingColor:Color(0x50e8c0,0) endingColor:Color(0x50e8c0,1)]
        drawFromPoint:trace[0] toPoint:NSMakePoint(339,165) options:NSGradientDrawsAfterEndingLocation];
    [NSGraphicsContext restoreGraphicsState];

    // Finder chooses the label ink. Keep both light and dark captions legible.
    for (NSValue *rect in @[[NSValue valueWithRect:NSMakeRect(109,223,86,24)],
                            [NSValue valueWithRect:NSMakeRect(386,223,124,24)]]) {
        NSBezierPath *plate = [NSBezierPath bezierPathWithRoundedRect:rect.rectValue xRadius:7 yRadius:7];
        [Color(0x869fb2,.9) setFill];
        [plate fill];
        [Color(0xc5e1f8,.38) setStroke];
        plate.lineWidth = .75;
        [plate stroke];
    }

    // Synthetic candles, independent of the user's workspace and any live price feed.
    NSBezierPath *average = [NSBezierPath bezierPath];
    CGFloat last=291;
    for (int n=0;n<82;n++) {
        CGFloat x=n*7.6-6, open=last+1.6*cos(n*1.6);
        CGFloat close=289-.13*n-14*sin(n*.22)+7*cos(n*.57)+4*cos(n*2.47)
                     - MAX(0,n-67)*5.95+5*sin(n*.089);
        CGFloat top=MIN(open,close), bottom=MAX(open,close);
        NSColor *c=Color(close<open ? 0x50e8c0 : 0xfa8796, .34+.42*pow((x-300)/300,2));
        Line(NSMakePoint(x,top-9-5*sin(n*3.76)), NSMakePoint(x,bottom+6+4*sin(n*3.11)),c,1);
        [c setFill];
        NSRectFill(NSMakeRect(x-2.15,top,4.3,MAX(1.7,bottom-top)));
        CGFloat y=297-.13*n-11*sin((n-4)*.22)-MAX(0,n-68)*5.9;
        if (n) [average lineToPoint:NSMakePoint(x,y)];
        else [average moveToPoint:NSMakePoint(x,y)];
        last=close;
    }
    [Color(0x50e8c0,.48) setStroke];
    [average stroke];
    NSBezierPath *slow = [NSBezierPath bezierPath];
    [slow moveToPoint:NSMakePoint(-3,315)];
    [slow curveToPoint:NSMakePoint(134,295) controlPoint1:NSMakePoint(55,301) controlPoint2:NSMakePoint(82,281)];
    [slow curveToPoint:NSMakePoint(258,301) controlPoint1:NSMakePoint(186,309) controlPoint2:NSMakePoint(198,326)];
    [slow curveToPoint:NSMakePoint(375,289) controlPoint1:NSMakePoint(318,276) controlPoint2:NSMakePoint(322,271)];
    [slow curveToPoint:NSMakePoint(505,285) controlPoint1:NSMakePoint(428,307) controlPoint2:NSMakePoint(441,319)];
    [slow curveToPoint:NSMakePoint(605,243) controlPoint1:NSMakePoint(569,251) controlPoint2:NSMakePoint(558,248)];
    [Color(0x82adff,.32) setStroke];
    [slow stroke];
}

int main(int argc, const char *argv[]) {
    @autoreleasepool {
        if (argc!=2) return 1;
        NSMutableArray *images=[NSMutableArray array];
        for (int scale=1; scale<=2; ++scale) {
            NSBitmapImageRep *image=[[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL
                pixelsWide:600*scale pixelsHigh:Height*scale bitsPerSample:8 samplesPerPixel:4
                hasAlpha:YES isPlanar:NO colorSpaceName:NSCalibratedRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
            CGContextRef ctx=[NSGraphicsContext graphicsContextWithBitmapImageRep:image].CGContext;
            CGContextTranslateCTM(ctx,0,Height*scale);
            CGContextScaleCTM(ctx,scale,-scale);
            NSGraphicsContext.currentContext=[NSGraphicsContext graphicsContextWithCGContext:ctx flipped:YES];
            Draw();
            NSGraphicsContext.currentContext=nil;
            image.size=NSMakeSize(600,Height);
            [images addObject:image];
        }
        NSData *data=[NSBitmapImageRep TIFFRepresentationOfImageRepsInArray:images
                                                          usingCompression:NSTIFFCompressionLZW factor:1];
        return [data writeToFile:@(argv[1]) atomically:YES] ? 0 : 1;
    }
}
