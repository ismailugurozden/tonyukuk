plugins {
    id("com.android.application") version "8.8.0"
    id("org.jetbrains.kotlin.android") version "2.1.0"
    id("com.google.gms.google-services") version "4.4.2"
}

android {
    namespace = "com.tonyukuk.sentinels"
    compileSdk = 35

    defaultConfig {
        applicationId = "com.tonyukuk.sentinels"
        minSdk = 26
        targetSdk = 35
        versionCode = 10000
        versionName = "1.0.0"

        ndk {
            abiFilters += listOf("arm64-v8a")
        }

        externalNativeBuild {
            cmake {
                cppFlags += listOf("-std=c++20", "-O3")
                arguments += listOf(
                    "-DANDROID_STL=c++_shared",
                    "-DCMAKE_SHARED_LINKER_FLAGS=-Wl,-z,max-page-size=16384"
                )
            }
        }
    }

    assetPacks += listOf(
        ":arena_silk_citadel",
        ":arena_caspian_rig",
        ":arena_orkhon_valley",
        ":arena_altai_vault"
    )

    bundle {
        language { enableSplit = true }
        density { enableSplit = true }
        abi { enableSplit = true }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    packaging {
        jniLibs {
            useLegacyPackaging = false
        }
    }

    externalNativeBuild {
        cmake {
            path = file("../../shared-core/CMakeLists.txt")
            version = "3.22.1"
        }
    }
}

dependencies {
    // Core AndroidX + Immersive Game Lifecycle
    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.lifecycle:lifecycle-process:2.8.7")
    implementation("androidx.games:games-frame-pacing:2.1.2")

    // Firebase Android BoM (shared /players & /leaderboard schema)
    implementation(platform("com.google.firebase:firebase-bom:33.9.0"))
    implementation("com.google.firebase:firebase-auth-ktx")
    implementation("com.google.firebase:firebase-firestore-ktx")
    implementation("com.google.firebase:firebase-crashlytics-ktx")

    // Credential Manager + Play Integrity + Play Asset Delivery
    implementation("androidx.credentials:credentials:1.5.0-rc01")
    implementation("androidx.credentials:credentials-play-services-auth:1.5.0-rc01")
    implementation("com.google.android.play:integrity:1.4.0")
    implementation("com.google.android.play:asset-delivery-ktx:2.3.0")

    // Low-latency Real-Time WebSocket + Spatial Audio (Oboe)
    implementation("com.squareup.okhttp3:okhttp:4.12.0")
    implementation("com.google.oboe:oboe:1.9.0")
}
