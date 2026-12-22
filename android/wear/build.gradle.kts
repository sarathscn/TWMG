import java.util.Properties

plugins {
    id("com.android.application")
}

// The watch app: shows the summary the phone app sends over the Wearable Data Layer (see app/WatchSync.kt).
// It must share the phone app's applicationId and signing key, or the Data Layer won't connect the two.
val signingFile = File(System.getenv("TWMG_KEYSTORE_PROPERTIES") ?: "${System.getProperty("user.home")}/.twmg-signing/keystore.properties")
val signing = Properties().apply { if (signingFile.exists()) signingFile.inputStream().use { load(it) } }

@Suppress("UNCHECKED_CAST")
val release = groovy.json.JsonSlurper().parse(rootProject.file("../android-release.json")) as Map<String, Any>

android {
    namespace = "com.sarathscn.twmg.wear"
    compileSdk = 37

    defaultConfig {
        applicationId = "com.sarathscn.twmg"
        minSdk = 30
        targetSdk = 37
        // Google Play needs a different version code for the watch build; this keeps it above every phone build.
        versionCode = 1_000_000 + (release["versionCode"] as Number).toInt()
        versionName = release["versionName"] as String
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
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"))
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
    implementation("com.google.android.gms:play-services-wearable:20.0.1")
    // Tile (swipe from the watch face) and complication (on the watch face) showing this month's spending.
    implementation("androidx.wear.tiles:tiles:1.4.1")
    implementation("androidx.wear.protolayout:protolayout:1.2.1")
    implementation("androidx.wear.watchface:watchface-complications-data-source:1.2.1")
    implementation("androidx.concurrent:concurrent-futures:1.2.0")
    testImplementation("junit:junit:4.13.2")
    // The real org.json for unit tests (android.jar only has stubs).
    testImplementation("org.json:json:20240303")
}
