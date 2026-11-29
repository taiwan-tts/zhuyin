// zhuyin 的 Kotlin（Android AAR）實作。
// 下游開發時可用 includeBuild 指向本資料夾，以本機原始碼取代 JitPack 上的版本。
pluginManagement {
	repositories {
		google {
			content {
				includeGroupByRegex("com\\.android.*")
				includeGroupByRegex("com\\.google.*")
				includeGroupByRegex("androidx.*")
			}
		}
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

rootProject.name = "zhuyin-kotlin"
include(":zhuyin")
