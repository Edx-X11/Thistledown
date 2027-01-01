plugins { id("com.android.application") }

val v = rootProject.file("../VERSION").readText().trim()
val parts = v.split(".").map(String::toInt)

android {
    namespace = "xyz.etworks.thistledown"
    compileSdk = 36
    defaultConfig {
        applicationId = "xyz.etworks.thistledown"
        minSdk = 26
        targetSdk = 36
        versionCode = parts[0] * 10000 + parts[1] * 100 + parts.getOrElse(2) { 0 }
        versionName = v
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    val store = System.getenv("ANDROID_KEYSTORE")
    if (store != null) signingConfigs.create("release") {
        storeFile = file(store)
        storePassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
        keyAlias = System.getenv("ANDROID_KEY_ALIAS")
        keyPassword = System.getenv("ANDROID_KEYSTORE_PASSWORD")
    }
    buildTypes { release { isMinifyEnabled = false; signingConfig = signingConfigs.getByName(if (store != null) "release" else "debug") } }
    lint { checkReleaseBuilds = false }
}
