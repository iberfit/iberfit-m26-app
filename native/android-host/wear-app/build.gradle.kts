plugins {
    id("com.android.application")
}

android {
    namespace = "cl.iberfit.m26.wear"
    compileSdk = 36

    defaultConfig {
        applicationId = "cl.iberfit.m26"
        minSdk = 30
        targetSdk = 36
        versionCode = 265703
        versionName = "26.57.2-wear"
    }

    // Release signing is supplied ONLY by the restricted GitHub environment.
    // Empty/missing credentials continue to allow CI compilation of unsigned
    // binaries, but the publication workflow refuses to ship them.
    val signingReady = listOf(
        "IBERFIT_ANDROID_RELEASE_KEYSTORE_PATH",
        "IBERFIT_ANDROID_RELEASE_STORE_PASSWORD",
        "IBERFIT_ANDROID_RELEASE_KEY_ALIAS",
        "IBERFIT_ANDROID_RELEASE_KEY_PASSWORD"
    ).all { !System.getenv(it).isNullOrBlank() }
    signingConfigs {
        if (signingReady) {
            create("iberfitProduction") {
                storeFile = file(System.getenv("IBERFIT_ANDROID_RELEASE_KEYSTORE_PATH"))
                storePassword = System.getenv("IBERFIT_ANDROID_RELEASE_STORE_PASSWORD")
                keyAlias = System.getenv("IBERFIT_ANDROID_RELEASE_KEY_ALIAS")
                keyPassword = System.getenv("IBERFIT_ANDROID_RELEASE_KEY_PASSWORD")
                enableV1Signing = false
                enableV2Signing = true
            }
        }
    }

    buildFeatures { resValues = true }

    // The phone DEBUG host already uses this suffix. Both peers must have
    // identical application IDs and signing certificates for Wear Data Layer.
    buildTypes {
        getByName("debug") {
            applicationIdSuffix = ".qa"
            // Only an explicitly compiled QA candidate excludes legacy capture.
            resValue("bool", "cl360_exclusive_capture_qa", (System.getenv("IBERFIT_ULTIMATE_WEAR_EXCLUSIVE_QA") == "true").toString())
            // Public pin only. Missing/invalid values leave DEBUG proof ingress absent.
            val spki = System.getenv("IBERFIT_CL360_BINDING_SPKI").orEmpty()
            val pin = System.getenv("IBERFIT_CL360_BINDING_PIN_SHA256").orEmpty()
            resValue("string", "cl360_binding_public_spki", spki.takeIf { it.matches(Regex("[A-Za-z0-9+/=]{1,512}")) } ?: "disabled")
            resValue("string", "cl360_binding_pin_sha256", pin.takeIf { it.matches(Regex("[a-f0-9]{64}")) } ?: "disabled")
        }
        getByName("release") {
            resValue("bool", "cl360_exclusive_capture_qa", "false")
            isDebuggable = false
            isMinifyEnabled = true
            if (signingReady) signingConfig = signingConfigs.getByName("iberfitProduction")
        }
    }

    sourceSets {
        getByName("debug") {
            kotlin.directories.addAll(listOf("../shared-debug/java"))
            res.srcDir("../shared-debug/res")
        }
        getByName("main") {
            kotlin.directories.addAll(
                listOf(
                    "src/main/java",
                    "../../android/heart-rate",
                    "../../android/runtime",
                    "../../android/ble",
                    "../../android/wear"
                )
            )
        }
    }
}

dependencies {
    testImplementation("junit:junit:4.13.2")
    implementation("androidx.health:health-services-client:1.1.0-rc02")
    // ContextCompat receiver flags require Core >= 1.9; declare the direct public API dependency.
    implementation("androidx.core:core:1.13.1")

    // ExerciseClient public methods return Guava ListenableFuture. Health Services
    // keeps Guava as an implementation dependency, so the app must expose Guava
    // on its own compile classpath when it directly consumes those methods.
    implementation("com.google.guava:guava:32.0.1-android")

    implementation("androidx.webkit:webkit:1.16.0")
    implementation("com.google.android.gms:play-services-wearable:20.0.1")
}