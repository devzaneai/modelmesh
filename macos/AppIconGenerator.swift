import AppKit
import CoreGraphics
import Foundation

// Generates a crisp 1024x1024 macOS App Icon PNG for Pirate-Face Vault
let size: CGFloat = 1024
let outPath = CommandLine.arguments.count > 1 ? CommandLine.arguments[1] : "icon_1024.png"

let rep = NSBitmapImageRep(
    bitmapDataPlanes: nil,
    pixelsWide: Int(size),
    pixelsHigh: Int(size),
    bitsPerSample: 8,
    samplesPerPixel: 4,
    hasAlpha: true,
    isPlanar: false,
    colorSpaceName: .deviceRGB,
    bytesPerRow: 0,
    bitsPerPixel: 0
)!

NSGraphicsContext.saveGraphicsState()
let ctx = NSGraphicsContext(bitmapImageRep: rep)!
NSGraphicsContext.current = ctx
let cg = ctx.cgContext

// macOS squircle inset (standard 100px margin around 824x824 rounded square)
let inset: CGFloat = 92
let cardRect = CGRect(x: inset, y: inset, width: size - inset * 2, height: size - inset * 2)
let cornerRadius: CGFloat = 190
let cardPath = CGPath(roundedRect: cardRect, cornerWidth: cornerRadius, cornerHeight: cornerRadius, transform: nil)

// Outer soft shadow
cg.saveGState()
cg.setShadow(offset: CGSize(width: 0, height: -14), blur: 36, color: NSColor(calibratedWhite: 0, alpha: 0.45).cgColor)
cg.addPath(cardPath)
cg.setFillColor(NSColor(calibratedRed: 0.03, green: 0.05, blue: 0.09, alpha: 1.0).cgColor)
cg.fillPath()
cg.restoreGState()

// Clip to squircle
cg.saveGState()
cg.addPath(cardPath)
cg.clip()

// Deep cosmic obsidian base gradient
let colorSpace = CGColorSpaceCreateDeviceRGB()
let bgColors = [
    NSColor(calibratedRed: 0.035, green: 0.055, blue: 0.115, alpha: 1.0).cgColor,
    NSColor(calibratedRed: 0.065, green: 0.085, blue: 0.175, alpha: 1.0).cgColor,
    NSColor(calibratedRed: 0.030, green: 0.045, blue: 0.090, alpha: 1.0).cgColor,
] as CFArray
let bgGrad = CGGradient(colorsSpace: colorSpace, colors: bgColors, locations: [0.0, 0.52, 1.0])!
cg.drawLinearGradient(bgGrad, start: CGPoint(x: 120, y: size - 100), end: CGPoint(x: size - 120, y: 100), options: [])

// Radial cyan glow top-left
let cyanGlow = CGGradient(
    colorsSpace: colorSpace,
    colors: [
        NSColor(calibratedRed: 0.05, green: 0.78, blue: 0.96, alpha: 0.42).cgColor,
        NSColor(calibratedRed: 0.05, green: 0.78, blue: 0.96, alpha: 0.0).cgColor,
    ] as CFArray,
    locations: [0.0, 1.0]
)!
cg.drawRadialGradient(cyanGlow, startCenter: CGPoint(x: 310, y: 740), startRadius: 10, endCenter: CGPoint(x: 310, y: 740), endRadius: 430, options: [])

// Radial violet glow bottom-right
let violetGlow = CGGradient(
    colorsSpace: colorSpace,
    colors: [
        NSColor(calibratedRed: 0.56, green: 0.34, blue: 0.96, alpha: 0.38).cgColor,
        NSColor(calibratedRed: 0.56, green: 0.34, blue: 0.96, alpha: 0.0).cgColor,
    ] as CFArray,
    locations: [0.0, 1.0]
)!
cg.drawRadialGradient(violetGlow, startCenter: CGPoint(x: 730, y: 290), startRadius: 10, endCenter: CGPoint(x: 730, y: 290), endRadius: 440, options: [])

// Subtle vault precision ring
let center = CGPoint(x: size / 2, y: size / 2)
cg.setStrokeColor(NSColor(calibratedRed: 0.35, green: 0.80, blue: 1.0, alpha: 0.16).cgColor)
cg.setLineWidth(6)
cg.addArc(center: center, radius: 310, startAngle: 0, endAngle: .pi * 2, clockwise: false)
cg.strokePath()

// Subtle dashed orbital ring
cg.saveGState()
cg.setStrokeColor(NSColor(calibratedRed: 0.65, green: 0.48, blue: 1.0, alpha: 0.22).cgColor)
cg.setLineWidth(4)
cg.setLineDash(phase: 0, lengths: [18, 16])
cg.addArc(center: center, radius: 264, startAngle: 0, endAngle: .pi * 2, clockwise: false)
cg.strokePath()
cg.restoreGState()

// Stylized Horseshoe Magnet (rotated 45 deg for dynamic futuristic vault mark)
cg.saveGState()
cg.translateBy(x: center.x, y: center.y)
cg.rotate(by: -.pi / 6)

let uPath = CGMutablePath()
let legW: CGFloat = 88
let innerR: CGFloat = 104
let outerR: CGFloat = innerR + legW
let legTop: CGFloat = 165

// Draw horseshoe stroke path cleanly
uPath.move(to: CGPoint(x: -(innerR + legW / 2), y: legTop))
uPath.addLine(to: CGPoint(x: -(innerR + legW / 2), y: -25))
uPath.addArc(
    center: CGPoint(x: 0, y: -25),
    radius: innerR + legW / 2,
    startAngle: .pi,
    endAngle: 0,
    clockwise: false
)
uPath.addLine(to: CGPoint(x: innerR + legW / 2, y: legTop))

let strokedMagnet = uPath.copy(strokingWithWidth: legW, lineCap: .butt, lineJoin: .round, miterLimit: 10)

// Magnet glow shadow
cg.saveGState()
cg.setShadow(offset: .zero, blur: 36, color: NSColor(calibratedRed: 0.12, green: 0.80, blue: 0.98, alpha: 0.55).cgColor)
cg.addPath(strokedMagnet)
cg.clip()

let magGrad = CGGradient(
    colorsSpace: colorSpace,
    colors: [
        NSColor(calibratedRed: 0.13, green: 0.83, blue: 0.96, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 0.23, green: 0.52, blue: 0.98, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 0.58, green: 0.32, blue: 0.97, alpha: 1.0).cgColor,
    ] as CFArray,
    locations: [0.0, 0.48, 1.0]
)!
cg.drawLinearGradient(
    magGrad,
    start: CGPoint(x: -outerR, y: legTop),
    end: CGPoint(x: outerR, y: -outerR - 30),
    options: []
)
cg.restoreGState()

// Bright silver/cyan magnetic poles (tips)
let tipH: CGFloat = 62
let leftTip = CGRect(x: -outerR, y: legTop - tipH, width: legW, height: tipH)
let rightTip = CGRect(x: innerR, y: legTop - tipH, width: legW, height: tipH)
let tipGrad = CGGradient(
    colorsSpace: colorSpace,
    colors: [
        NSColor(calibratedRed: 0.94, green: 0.98, blue: 1.0, alpha: 1.0).cgColor,
        NSColor(calibratedRed: 0.72, green: 0.88, blue: 0.98, alpha: 1.0).cgColor,
    ] as CFArray,
    locations: [0.0, 1.0]
)!

for tip in [leftTip, rightTip] {
    cg.saveGState()
    let tp = CGPath(roundedRect: tip, cornerWidth: 12, cornerHeight: 12, transform: nil)
    cg.addPath(tp)
    cg.clip()
    cg.drawLinearGradient(tipGrad, start: CGPoint(x: tip.minX, y: tip.maxY), end: CGPoint(x: tip.maxX, y: tip.minY), options: [])
    cg.restoreGState()
}

// Energy spark nodes between poles (representing AI neural weights / torrent pieces)
let sparks: [(CGFloat, CGFloat, CGFloat)] = [
    (0, legTop + 34, 18),
    (-52, legTop + 62, 11),
    (52, legTop + 62, 11),
]
for (sx, sy, sr) in sparks {
    cg.saveGState()
    cg.setShadow(offset: .zero, blur: 18, color: NSColor(calibratedRed: 0.25, green: 0.95, blue: 0.85, alpha: 0.9).cgColor)
    cg.setFillColor(NSColor(calibratedRed: 0.65, green: 1.0, blue: 0.95, alpha: 1.0).cgColor)
    cg.fillEllipse(in: CGRect(x: sx - sr, y: sy - sr, width: sr * 2, height: sr * 2))
    cg.restoreGState()
}

cg.restoreGState()

// Crisp inner glass rim border
cg.addPath(cardPath)
cg.setStrokeColor(NSColor(calibratedWhite: 1.0, alpha: 0.16).cgColor)
cg.setLineWidth(6)
cg.strokePath()

cg.restoreGState()
NSGraphicsContext.restoreGraphicsState()

let pngData = rep.representation(using: .png, properties: [:])!
try pngData.write(to: URL(fileURLWithPath: outPath))
print("Generated icon PNG at \(outPath)")
