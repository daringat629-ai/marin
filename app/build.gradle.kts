plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "kg.orvi.novahome"
    compileSdk = 34

    defaultConfig {
        applicationId = "kg.orvi.novahome"
        minSdk = 28
        targetSdk = 34
        versionCode = 2
        versionName = "2.0"
    }

    // Постоянный ключ: новые сборки ставятся поверх старых без удаления
    signingConfigs {
        create("nova") {
            storeFile = file("novahome.jks")
            storePassword = "novahome"
            keyAlias = "novahome"
            keyPassword = "novahome"
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = false
            signingConfig = signingConfigs.getByName("nova")
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions {
        jvmTarget = "17"
    }
    lint {
        abortOnError = false
        checkReleaseBuilds = false
    }
}
