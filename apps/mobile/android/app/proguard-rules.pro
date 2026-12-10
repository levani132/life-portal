# LP-316: the release build is shrunk and obfuscated with R8 (Google Play asks for it). Libraries
# bring their own rules (Capacitor keeps every plugin class and @PluginMethod the bridge calls by
# name); these keep what is found by name here.

# The app's own classes: activities, receivers, widgets and services are named in the manifest,
# plugins in MainActivity and the bridge. It is a small part of the code; the libraries are the bulk.
-keep class one.lifeportal.app.** { *; }

# The web bridge: Capacitor and the Cordova layer it carries are reached from the web view.
-keep class com.getcapacitor.** { *; }
-keep class org.apache.cordova.** { *; }

# Readable crash stacks (Crashlytics and Play get the mapping file with each release).
-keepattributes SourceFile,LineNumberTable,*Annotation*,Signature,InnerClasses,EnclosingMethod
-renamesourcefileattribute SourceFile

# Compile-time annotations and optional TLS providers that are not on Android.
-dontwarn javax.annotation.**
-dontwarn javax.lang.model.**
-dontwarn org.checkerframework.**
-dontwarn com.google.errorprone.annotations.**
-dontwarn com.google.j2objc.annotations.**
-dontwarn org.codehaus.mojo.animal_sniffer.**
-dontwarn org.conscrypt.**
-dontwarn org.bouncycastle.**
-dontwarn org.openjsse.**
