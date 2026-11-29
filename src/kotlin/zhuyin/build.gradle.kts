// zhuyin 的 Android 函式庫（AAR）。
//
// - 版本號：讀 repo 根目錄的 package.json（三語言共用的唯一來源），產生 ZhuyinVersion.kt。
// - 資料：把 repo 根目錄的 dist/data/characters.json、words.json 打包進 AAR 的
//   assets/zhuyin-data/（與下游 app 原本的 assets 路徑相同）。
// - 測試：JVM 單元測試直接讀 repo 根目錄的 dist/data/ 與 tests/fixtures/，與 JS、Python 版跑同一份案例。

import groovy.json.JsonSlurper

plugins {
	id("com.android.library")
	id("maven-publish")
}

/** zhuyin repo 根目錄（本 Gradle 專案位於其 src/kotlin/ 子資料夾） */
val zhuyinRoot: File = rootDir.parentFile.parentFile

@Suppress("UNCHECKED_CAST")
val zhuyinVersion: String =
	(JsonSlurper().parse(zhuyinRoot.resolve("package.json")) as Map<String, Any>)["version"] as String

/**
 * 發布用的版本字串。JitPack 建置時以環境變數 VERSION 傳入 tag 名稱（例如 v0.2.0），
 * 發布的版本必須與它相同 JitPack 才找得到；同時檢查 tag 與 package.json 一致，避免打錯 tag。
 * 本機發布（publishToMavenLocal）則直接用 package.json 的版本。
 */
val publishVersion: String = if (System.getenv("JITPACK") == "true") {
	val tag = System.getenv("VERSION") ?: error("JitPack 未提供 VERSION 環境變數")
	check(tag.removePrefix("v") == zhuyinVersion) {
		"git tag $tag 與 package.json 的版本 $zhuyinVersion 不一致"
	}
	tag
} else {
	zhuyinVersion
}

group = "com.github.taiwan-tts"
version = publishVersion

/** 產生帶版本號常數的 Kotlin 原始碼 */
abstract class GenerateVersionTask : DefaultTask() {
	@get:Input
	abstract val versionName: Property<String>

	@get:OutputDirectory
	abstract val outputDir: DirectoryProperty

	@TaskAction
	fun generate() {
		val dir = outputDir.get().asFile.resolve("com/abstreamace/zhuyin")
		dir.mkdirs()
		dir.resolve("ZhuyinVersion.kt").writeText(
			"""
			|// 由 kotlin/zhuyin/build.gradle.kts 依 package.json 產生，請勿手動編輯。
			|package com.abstreamace.zhuyin
			|
			|/** 套件版本（與 package.json、JS、Python 版相同） */
			|object ZhuyinVersion {
			|	const val VERSION: String = "${versionName.get()}"
			|}
			|""".trimMargin(),
		)
	}
}

/** 把 data/ 底下的 characters.json、words.json 複製成 AAR assets 的 zhuyin-data/ */
abstract class CopyZhuyinDataTask : DefaultTask() {
	@get:InputFiles
	abstract val dataFiles: ConfigurableFileCollection

	@get:OutputDirectory
	abstract val outputDir: DirectoryProperty

	@TaskAction
	fun copy() {
		val dir = outputDir.get().asFile.resolve("zhuyin-data")
		dir.deleteRecursively()
		dir.mkdirs()
		dataFiles.forEach { it.copyTo(dir.resolve(it.name), overwrite = true) }
	}
}

val generateVersion = tasks.register<GenerateVersionTask>("generateZhuyinVersion") {
	versionName.set(zhuyinVersion)
}

val copyZhuyinData = tasks.register<CopyZhuyinDataTask>("copyZhuyinData") {
	dataFiles.from(zhuyinRoot.resolve("dist/data/characters.json"), zhuyinRoot.resolve("dist/data/words.json"))
}

android {
	namespace = "com.abstreamace.zhuyin"
	compileSdk = 37

	defaultConfig {
		minSdk = 24
		consumerProguardFiles("consumer-rules.pro")
	}

	compileOptions {
		sourceCompatibility = JavaVersion.VERSION_17
		targetCompatibility = JavaVersion.VERSION_17
	}

	testOptions {
		unitTests.all {
			it.systemProperty("zhuyin.root", zhuyinRoot.absolutePath)
			// 測試讀的 repo 檔案要宣告為輸入，否則資料或標準答案改了，Gradle 仍會沿用快取的測試結果
			it.inputs.files(
				zhuyinRoot.resolve("package.json"),
				zhuyinRoot.resolve("dist/data/characters.json"),
				zhuyinRoot.resolve("dist/data/words.json"),
				zhuyinRoot.resolve("tests/fixtures/resolve-cases.json"),
			).withPropertyName("zhuyinTestData")
			it.inputs.files(zhuyinRoot.resolve("build/parity/golden.json"))
				.withPropertyName("zhuyinParityGolden").optional()
		}
	}

	publishing {
		singleVariant("release") {
			withSourcesJar()
		}
	}
}

androidComponents {
	onVariants { variant ->
		variant.sources.kotlin?.addGeneratedSourceDirectory(generateVersion, GenerateVersionTask::outputDir)
		variant.sources.assets?.addGeneratedSourceDirectory(copyZhuyinData, CopyZhuyinDataTask::outputDir)
	}
}

dependencies {
	implementation("org.jetbrains.kotlinx:kotlinx-coroutines-core:1.11.0")

	testImplementation("junit:junit:4.13.2")
	// Android 的 org.json 在 JVM 單元測試中只是空殼，測試改用真正的實作
	testImplementation("org.json:json:20240303")
}

afterEvaluate {
	publishing {
		publications {
			create<MavenPublication>("release") {
				from(components["release"])
				groupId = "com.github.taiwan-tts"
				artifactId = "zhuyin"
				version = publishVersion
			}
		}
	}
}
