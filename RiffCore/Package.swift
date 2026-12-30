// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "RiffCore",
    platforms: [.iOS(.v17)],
    products: [.library(name: "RiffCore", targets: ["RiffCore"])],
    targets: [
        .target(name: "RiffCore"),
        .testTarget(name: "RiffCoreTests", dependencies: ["RiffCore"]),
    ]
)
