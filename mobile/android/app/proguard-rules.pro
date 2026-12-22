# Tonyukuk'un Fedaileri — R8 / ProGuard Keep Rules for Native Release AAB

# Preserve JNI bridge & native entrypoints
-keepclasseswithmembernames class com.tonyukuk.sentinels.NativeCoreBridge {
    native <methods>;
}
-keep class com.tonyukuk.sentinels.NativeCoreBridge$* { *; }

# Preserve Baseline Profile / Vulkan lifecycle classes referenced via reflection
-keep class com.tonyukuk.sentinels.MainActivity { *; }
-keep class com.tonyukuk.sentinels.VulkanPipelineManager { *; }
-keep class com.tonyukuk.sentinels.VulkanGameSurfaceView { *; }
-keep class com.tonyukuk.sentinels.PlayAssetDeliveryManager { *; }

# Firebase Auth / Firestore / Crashlytics
-keepattributes *Annotation*,Signature,InnerClasses,EnclosingMethod
-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.tasks.** { *; }

# Play Integrity & Credential Manager
-keep class com.google.android.play.core.integrity.** { *; }
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }

# OkHttp WebSocket
-dontwarn okhttp3.**
-dontwarn okio.**
