import java.util.Properties

plugins {
    id("com.android.application")
}

// Release signing is read from a properties file kept outside the repository
// (default ~/.twmg-signing/keystore.properties, or TWMG_KEYSTORE_PROPERTIES).
val signingFile = File(System.getenv("TWMG_KEYSTORE_PROPERTIES") ?: "${System.getProperty("user.home")}/.twmg-signing/keystore.properties")
val signing = Properties().apply { if (signingFile.exists()) signingFile.inputStream().use { load(it) } }

// One version for the app and the website: android-release.json (repo root) is read here for the build and
// served by /api/app-version as the latest release, so the About page can compare the two.
@Suppress("UNCHECKED_CAST")
val release = groovy.json.JsonSlurper().parse(rootProject.file("../android-release.json")) as Map<String, Any>

android {
    namespace = "com.sarathscn.twmg"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.sarathscn.twmg"
        minSdk = 26
        targetSdk = 37
        versionCode = (release["versionCode"] as Number).toInt()
        versionName = release["versionName"] as String
        buildConfigField("String", "APP_URL", "\"https://twmg.vercel.app\"")
    }

    signingConfigs {
        if (signingFile.exists()) {
            create("release") {
                storeFile = File(signingFile.parentFile, signing.getProperty("storeFile"))
                storePassword = signing.getProperty("storePassword")
                keyAlias = signing.getProperty("keyAlias")
                keyPassword = signing.getProperty("keyPassword")
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            if (signingFile.exists()) signingConfig = signingConfigs.getByName("release")
        }
    }

    buildFeatures { buildConfig = true }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
    implementation("androidx.activity:activity-ktx:1.9.3")
    implementation("androidx.fragment:fragment-ktx:1.8.5")
    // Native launch screen on every supported Android version (Android 12's API, back-ported).
    implementation("androidx.core:core-splashscreen:1.0.1")
    // AppCompat theme/activity: required by the biometric library's dialogs.
    implementation("androidx.appcompat:appcompat:1.7.0")
    // System biometric prompt for App lock; biometric data never reaches the app.
    implementation("androidx.biometric:biometric:1.1.0")
    // WebAuthn (passkeys) inside the WebView on supported devices.
    implementation("androidx.webkit:webkit:1.14.0")
    // Background reminder sync and delivery that survive Doze and process death.
    implementation("androidx.work:work-runtime-ktx:2.12.0")
    // Sends the watch summary to the paired Wear OS watch (Wearable Data Layer).
    implementation("com.google.android.gms:play-services-wearable:20.0.1")
    testImplementation("junit:junit:4.13.2")
    // The real org.json for unit tests (android.jar only has stubs).
    testImplementation("org.json:json:20240303")
}
