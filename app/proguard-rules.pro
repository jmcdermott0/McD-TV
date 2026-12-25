# R8 rules for the Jarvis release build (isMinifyEnabled = true in app/build.gradle.kts).
#
# What is safe without rules: the app reads JSON with org.json by hand (no Gson, Moshi or
# kotlinx.serialization), uses no Class.forName or other reflection on its own classes and has no
# WebView @JavascriptInterface. Everything named in AndroidManifest.xml (MainActivity, FileProvider)
# is kept by AGP. Media3, Coil, coroutines, Compose and AndroidX ship their own consumer rules.

# Keep class and member names (shrinking and optimizing still run). Stack traces in logcat and the QA
# crash report stay readable, error text built from exception class names stays the same, and the
# baseline profile (src/main/baseline-prof.txt) matches the classes by name.
-dontobfuscate

# Readable stack traces.
-keepattributes SourceFile,LineNumberTable

# BuildConfig fields (TMDB_KEY, MDBLIST_KEY) are read directly, so R8 may inline them. Keeping the class
# costs nothing and makes the baked-in values easy to check in the APK.
-keep class com.mcd.tv.BuildConfig { *; }

# AWT and ImageIO are not on Android.
-dontwarn java.awt.**
-dontwarn javax.imageio.**

# Optional compile-time annotations some libraries reference.
-dontwarn org.jetbrains.annotations.**

# Java 9+ string concatenation in bytecode; D8/R8 desugar it, but some libraries still reference it.
-dontwarn java.lang.invoke.StringConcatFactory
