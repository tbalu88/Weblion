// swift-tools-version:5.9
import PackageDescription

let package = Package(
    name: "Ritmus",
    platforms: [.macOS(.v14)],
    targets: [
        .executableTarget(name: "Ritmus", path: "Sources/Ritmus")
    ]
)
