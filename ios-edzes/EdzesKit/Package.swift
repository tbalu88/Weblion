// swift-tools-version: 6.0
// EdzesKit – az Edzés app tiszta logikája (csak Foundation): gyakorlatkönyvtár, izomcsoportok, később a pótló edzés
// és a gépfelismerés párosítása. Önállóan tesztelhető: `swift test`.
import PackageDescription

let package = Package(
    name: "EdzesKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [.library(name: "EdzesKit", targets: ["EdzesKit"])],
    targets: [
        .target(name: "EdzesKit", resources: [.process("Resources")]),
        .testTarget(name: "EdzesKitTests", dependencies: ["EdzesKit"]),
    ]
)
