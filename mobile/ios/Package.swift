// swift-tools-version: 5.10
import PackageDescription

let package = Package(
    name: "TonyukukSentinelsIOS",
    defaultLocalization: "tr",
    platforms: [
        .iOS(.v16)
    ],
    products: [
        .library(
            name: "SentinelsIOSCore",
            targets: ["SentinelsIOSCore"]
        )
    ],
    dependencies: [
        .package(url: "https://github.com/firebase/firebase-ios-sdk.git", from: "11.6.0")
    ],
    targets: [
        .target(
            name: "SentinelsIOSCore",
            dependencies: [
                .product(name: "FirebaseAuth", package: "firebase-ios-sdk"),
                .product(name: "FirebaseFirestore", package: "firebase-ios-sdk")
            ],
            path: "Sources",
            resources: [
                .copy("PrivacyInfo.xcprivacy"),
                .process("Localizable.xcstrings")
            ]
        )
    ]
)
