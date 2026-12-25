package com.mcd.tv.data

import java.io.File

/** A file of this repo. Searched upwards, because Gradle and tools/run-unit-tests.sh start in different folders. */
internal fun repoFile(rel: String): File =
    generateSequence(File(System.getProperty("user.dir")).absoluteFile) { it.parentFile }
        .map { File(it, rel) }.firstOrNull { it.exists() }
        ?: throw AssertionError("$rel not found above " + System.getProperty("user.dir"))
