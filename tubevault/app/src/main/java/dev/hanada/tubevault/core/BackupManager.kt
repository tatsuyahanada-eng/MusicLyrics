package dev.hanada.tubevault.core

import android.content.Context
import android.content.Intent
import android.database.sqlite.SQLiteDatabase
import android.net.Uri
import android.util.Log
import dev.hanada.tubevault.data.AppDatabase
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.io.InputStream
import java.util.zip.Deflater
import java.util.zip.ZipEntry
import java.util.zip.ZipInputStream
import java.util.zip.ZipOutputStream
import kotlin.system.exitProcess

class BackupException(message: String) : Exception(message)

/**
 * Moves the whole library to another phone as one zip file.
 *
 * The zip holds the database (folders, play history, lyrics fixes and
 * cache), the settings, and optionally every media file under
 * [Storage.rootDir]. Copying the media folder alone is not enough: the
 * library list lives in the database, which other apps cannot reach.
 *
 * Restoring is done in two steps so the open database is never swapped out
 * from under the running app. [stageRestore] unpacks the media into place
 * and parks the database and settings in a staging folder, then restarts
 * the app. On the next launch [applyPendingRestore] moves them in before
 * anything opens the database.
 */
object BackupManager {

    private const val TAG = "BackupManager"
    private const val FORMAT = 1
    private const val DB_NAME = "tubevault.db"
    private const val PREFS_NAME = "tubevault_settings"
    private const val ENTRY_MANIFEST = "manifest.json"
    private const val ENTRY_DB = "db/$DB_NAME"
    private const val ENTRY_PREFS = "prefs.json"
    private const val MEDIA_PREFIX = "media/"
    private const val STAGING_DIR = "restore-staging"

    data class Progress(val doneBytes: Long, val totalBytes: Long)

    // ---- Backup ------------------------------------------------------------

    suspend fun backup(
        context: Context,
        database: AppDatabase,
        target: Uri,
        includeMedia: Boolean,
        onProgress: (Progress) -> Unit,
    ) = withContext(Dispatchers.IO) {
        val root = Storage.rootDir(context)
        val mediaFiles = if (includeMedia) {
            root.walkTopDown().filter { it.isFile }.toList()
        } else {
            emptyList()
        }
        val total = mediaFiles.sumOf { it.length() }

        // Fold the write-ahead log into the main file so that file alone is
        // a complete copy of the database.
        database.openHelper.writableDatabase
            .query("PRAGMA wal_checkpoint(TRUNCATE)").use { it.moveToFirst() }
        val dbFile = context.getDatabasePath(DB_NAME)

        val out = context.contentResolver.openOutputStream(target)
            ?: throw BackupException("保存先を開けませんでした")
        ZipOutputStream(out.buffered()).use { zip ->
            // Videos are already compressed; squeezing them again only costs time.
            zip.setLevel(Deflater.NO_COMPRESSION)

            val manifest = JSONObject()
                .put("format", FORMAT)
                .put("dbVersion", database.openHelper.readableDatabase.version)
                .put("root", root.absolutePath)
                .put("includesMedia", includeMedia)
                .put("createdAt", System.currentTimeMillis())
            zip.putText(ENTRY_MANIFEST, manifest.toString())
            zip.putText(ENTRY_PREFS, exportPrefs(context).toString())
            zip.putFile(ENTRY_DB, dbFile)

            var done = 0L
            mediaFiles.forEach { file ->
                val relative = file.relativeTo(root).invariantSeparatorsPath
                zip.putFile(MEDIA_PREFIX + relative, file)
                done += file.length()
                onProgress(Progress(done, total))
            }
        }
    }

    private fun ZipOutputStream.putText(name: String, text: String) {
        putNextEntry(ZipEntry(name))
        write(text.toByteArray(Charsets.UTF_8))
        closeEntry()
    }

    private fun ZipOutputStream.putFile(name: String, file: File) {
        putNextEntry(ZipEntry(name))
        file.inputStream().use { it.copyTo(this, BUFFER) }
        closeEntry()
    }

    private fun exportPrefs(context: Context): JSONObject {
        val all = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).all
        val values = JSONArray()
        all.forEach { (key, value) ->
            val type = when (value) {
                is Boolean -> "boolean"
                is Int -> "int"
                is Long -> "long"
                is Float -> "float"
                is String -> "string"
                else -> return@forEach
            }
            values.put(JSONObject().put("key", key).put("type", type).put("value", value))
        }
        return JSONObject().put("values", values)
    }

    // ---- Restore -----------------------------------------------------------

    /**
     * Unpacks [source]. Media goes straight to its folder; the database and
     * settings wait in the staging folder until [restartApp] and
     * [applyPendingRestore] put them in place.
     */
    suspend fun stageRestore(
        context: Context,
        source: Uri,
        onProgress: (Progress) -> Unit,
    ) = withContext(Dispatchers.IO) {
        val staging = File(context.filesDir, STAGING_DIR)
        staging.deleteRecursively()
        staging.mkdirs()
        val root = Storage.rootDir(context)
        val rootCanonical = root.canonicalFile
        val totalSize = runCatching {
            context.contentResolver.openAssetFileDescriptor(source, "r")?.use { it.length }
        }.getOrNull()?.takeIf { it > 0 } ?: 0L

        val input = context.contentResolver.openInputStream(source)
            ?: throw BackupException("バックアップファイルを開けませんでした")
        var manifest: JSONObject? = null
        var sawDb = false
        try {
            CountingStream(input.buffered()) { read -> onProgress(Progress(read, totalSize)) }.use { counted ->
                ZipInputStream(counted).use { zip ->
                    while (true) {
                        val entry = zip.nextEntry ?: break
                        if (entry.isDirectory) continue
                        when {
                            entry.name == ENTRY_MANIFEST -> {
                                val parsed = JSONObject(zip.readBytes().toString(Charsets.UTF_8))
                                checkManifest(parsed)
                                manifest = parsed
                                File(staging, ENTRY_MANIFEST).writeText(parsed.toString())
                            }

                            manifest == null ->
                                throw BackupException("YDPlayer のバックアップファイルではありません")

                            entry.name == ENTRY_PREFS ->
                                File(staging, ENTRY_PREFS).outputStream().use { zip.copyTo(it, BUFFER) }

                            entry.name == ENTRY_DB -> {
                                File(staging, DB_NAME).outputStream().use { zip.copyTo(it, BUFFER) }
                                sawDb = true
                            }

                            entry.name.startsWith(MEDIA_PREFIX) -> {
                                val dest = File(root, entry.name.removePrefix(MEDIA_PREFIX)).canonicalFile
                                // Never write outside the media folder, whatever the zip says.
                                if (!dest.path.startsWith(rootCanonical.path + File.separator)) continue
                                dest.parentFile?.mkdirs()
                                dest.outputStream().use { zip.copyTo(it, BUFFER) }
                            }
                        }
                    }
                }
            }
        } catch (e: BackupException) {
            staging.deleteRecursively()
            throw e
        } catch (e: Exception) {
            staging.deleteRecursively()
            throw BackupException("バックアップを読み込めませんでした: ${e.message}")
        }

        if (manifest == null || !sawDb) {
            staging.deleteRecursively()
            throw BackupException("バックアップファイルが壊れているか、YDPlayer のものではありません")
        }
        File(staging, "ready").writeText("1")
    }

    private fun checkManifest(manifest: JSONObject) {
        if (manifest.optInt("format", -1) != FORMAT) {
            throw BackupException("このバックアップ形式には対応していません")
        }
        if (manifest.optInt("dbVersion", 0) > AppDatabase.VERSION) {
            throw BackupException("新しいバージョンのアプリで作られたバックアップです。アプリを更新してから復元してください")
        }
    }

    /** Relaunches the app so the staged restore is applied on a clean start. */
    fun restartApp(context: Context) {
        val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
        val restart = Intent.makeRestartActivityTask(launch.component)
        context.startActivity(restart)
        exitProcess(0)
    }

    /**
     * Called from Application.onCreate before anything touches the database
     * or settings. Does nothing unless a restore was staged.
     */
    fun applyPendingRestore(context: Context) {
        val staging = File(context.filesDir, STAGING_DIR)
        if (!File(staging, "ready").exists()) {
            if (staging.exists()) staging.deleteRecursively()
            return
        }
        try {
            val manifest = JSONObject(File(staging, ENTRY_MANIFEST).readText())

            val dbFile = context.getDatabasePath(DB_NAME)
            dbFile.parentFile?.mkdirs()
            listOf("", "-wal", "-shm", "-journal").forEach { File(dbFile.path + it).delete() }
            File(staging, DB_NAME).copyTo(dbFile, overwrite = true)

            // The new phone's media folder can sit at a different path
            // (another user profile, an SD card), and every row stores an
            // absolute path — so the old prefix is swapped for the new one.
            val oldRoot = manifest.optString("root")
            val newRoot = Storage.rootDir(context).absolutePath
            if (oldRoot.isNotEmpty() && oldRoot != newRoot) {
                rewritePaths(dbFile, oldRoot, newRoot)
            }

            File(staging, ENTRY_PREFS).takeIf { it.exists() }?.let { importPrefs(context, JSONObject(it.readText())) }
        } catch (e: Exception) {
            Log.e(TAG, "applying the staged restore failed", e)
        } finally {
            staging.deleteRecursively()
        }
    }

    private fun rewritePaths(dbFile: File, oldRoot: String, newRoot: String) {
        SQLiteDatabase.openDatabase(dbFile.path, null, SQLiteDatabase.OPEN_READWRITE).use { db ->
            listOf("filePath", "thumbPath").forEach { column ->
                db.execSQL(
                    "UPDATE media_items SET $column = ? || substr($column, ?) " +
                        "WHERE substr($column, 1, ?) = ?",
                    arrayOf<Any>(newRoot, oldRoot.length + 1, oldRoot.length, oldRoot),
                )
            }
        }
    }

    private fun importPrefs(context: Context, json: JSONObject) {
        val editor = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE).edit().clear()
        val values = json.optJSONArray("values") ?: JSONArray()
        for (i in 0 until values.length()) {
            val item = values.getJSONObject(i)
            val key = item.getString("key")
            when (item.getString("type")) {
                "boolean" -> editor.putBoolean(key, item.getBoolean("value"))
                "int" -> editor.putInt(key, item.getInt("value"))
                "long" -> editor.putLong(key, item.getLong("value"))
                "float" -> editor.putFloat(key, item.getDouble("value").toFloat())
                "string" -> editor.putString(key, item.getString("value"))
            }
        }
        editor.commit()
    }

    private class CountingStream(
        private val inner: InputStream,
        private val onRead: (Long) -> Unit,
    ) : InputStream() {
        private var count = 0L
        private var lastReported = 0L

        override fun read(): Int = inner.read().also { if (it >= 0) advance(1) }

        override fun read(b: ByteArray, off: Int, len: Int): Int =
            inner.read(b, off, len).also { if (it > 0) advance(it.toLong()) }

        override fun close() = inner.close()

        private fun advance(n: Long) {
            count += n
            if (count - lastReported >= REPORT_EVERY) {
                lastReported = count
                onRead(count)
            }
        }
    }

    private const val BUFFER = 256 * 1024
    private const val REPORT_EVERY = 4L * 1024 * 1024
}
