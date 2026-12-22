pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}

dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}

rootProject.name = "TonyukukSentinelsAndroid"
include(":app")
include(":arena_silk_citadel")
include(":arena_caspian_rig")
include(":arena_orkhon_valley")
include(":arena_altai_vault")
