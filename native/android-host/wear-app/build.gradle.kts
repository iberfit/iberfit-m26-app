import java.util.Base64
import java.security.KeyFactory
import java.security.AlgorithmParameters
import java.security.MessageDigest
import java.security.spec.X509EncodedKeySpec
import java.security.spec.ECGenParameterSpec
import java.security.spec.ECParameterSpec
import java.security.interfaces.ECPublicKey

plugins {
    id("com.android.application")
}

// Public verification material only. No production authority or private key is stored in the APK.
val exclusiveProduction = System.getenv("IBERFIT_ULTIMATE_WEAR_EXCLUSIVE_PRODUCTION") == "true"
val productionPins = listOf(
    "IBERFIT_CL360_PROD_BINDING",
    "IBERFIT_CAPTURE_PROD_GRANT",
    "IBERFIT_CAPTURE_PROD_RECEIPT"
).map { prefix ->
    val spki = System.getenv(prefix + "_SPKI").orEmpty()
    val pin = System.getenv(prefix + "_PIN_SHA256").orEmpty()
    if (exclusiveProduction) {
        require(spki.matches(Regex("[A-Za-z0-9+/=]{1,512}")) && pin.matches(Regex("[a-f0-9]{64}"))) { "PRODUCTION_CAPTURE_PUBLIC_PIN_MISSING" }
        val bytes = Base64.getDecoder().decode(spki)
        require(Base64.getEncoder().encodeToString(bytes) == spki)
        val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(bytes)) as ECPublicKey
        val params = AlgorithmParameters.getInstance("EC").apply { init(ECGenParameterSpec("secp256r1")) }.getParameterSpec(ECParameterSpec::class.java)
        require(key.params.curve == params.curve && key.params.generator == params.generator && key.params.order == params.order && key.params.cofactor == params.cofactor)
        require(MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it.toInt() and 255) } == pin)
    }
    if (exclusiveProduction) spki to pin else "disabled" to "disabled"
}
if (exclusiveProduction) {
    val qaBinding = System.getenv("IBERFIT_CL360_BINDING_PIN_SHA256").orEmpty()
    require(qaBinding.matches(Regex("[a-f0-9]{64}"))) { "PRODUCTION_CAPTURE_QA_PIN_COMPARISON_MISSING" }
    val qaPins = setOf(qaBinding, "93a1827ee70d874c6443ca6a540821da2d95a8ea0da64bf25827f7c6ce0d9cd5", "8d5f1c92e2991e92e7278a34f1cdb84e2e6fcfb8e84e9711d985c867f96f626a")
    require(productionPins.map { it.second }.toSet().size == 3 && productionPins.none { it.second in qaPins }) { "PRODUCTION_CAPTURE_PUBLIC_PINS_NOT_INDEPENDENT" }
}

android {
    namespace = "cl.iberfit.m26.wear"
    compileSdk = 36

    defaultConfig {
        applicationId = "cl.iberfit.m26"
        minSdk = 30
        targetSdk = 36
        versionCode = 265704
        versionName = "26.57.4-wear"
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
            resValue("bool", "cl360_exclusive_capture_production", exclusiveProduction.toString())
            listOf("binding_public", "capture_grant", "capture_receipt").forEachIndexed { index, name ->
                resValue("string", "cl360_${name}_spki", productionPins[index].first)
                val pinName = if (index == 0) "cl360_binding_pin_sha256" else "cl360_${name}_pin_sha256"
                resValue("string", pinName, productionPins[index].second)
            }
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
        getByName("release") {
            // Same native engine and protocol sources; never import QA resources or manifest.
            kotlin.directories.addAll(listOf("src/debug/java", "../shared-debug/java"))
            java.srcDirs("src/debug/java", "../shared-debug/java")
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