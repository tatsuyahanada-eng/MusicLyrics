package dev.hanada.tubevault.ytdlp

import android.content.Context
import android.util.Log
import com.yausername.ffmpeg.FFmpeg
import com.yausername.youtubedl_android.YoutubeDL
import com.yausername.youtubedl_android.YoutubeDLRequest
import dev.hanada.tubevault.browser.CookieExporter
import dev.hanada.tubevault.core.MediaKind
import dev.hanada.tubevault.core.SearchResult
import dev.hanada.tubevault.core.Storage
import dev.hanada.tubevault.core.VideoQuality
import dev.hanada.tubevault.core.YouTubeUrls
import dev.hanada.tubevault.data.SettingsStore
import dev.hanada.tubevault.potoken.PoTokenProvider
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.sync.Mutex
import kotlinx.coroutines.sync.withLock
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.io.File

class YtDlpInitException(message: String, cause: Throwable?) : Exception(message, cause)

class YtDlpDownloadException(message: String) : Exception(message)

data class DownloadOutcome(
    val mediaFile: File,
    val thumbFile: File?,
    val sizeBytes: Long,
)

/**
 * Thin coroutine wrapper over the bundled yt-dlp + ffmpeg binaries.
 *
 * Every entry point calls [ensureInit] first: unpacking the native payload is
 * lazy so a cold start does not pay for it, and it must happen exactly once.
 */
class YtDlpEngine(
    private val context: Context,
    private val settings: SettingsStore,
    private val poTokens: PoTokenProvider,
) {

    private val initMutex = Mutex()

    @Volatile
    private var initialized = false

    /** The bundled QuickJS CLI, if this ABI's build produced one. */
    private val qjsPath: File? by lazy {
        File(context.applicationInfo.nativeLibraryDir, "libqjs.so").takeIf { it.exists() }
    }

    suspend fun ensureInit() {
        if (initialized) return
        initMutex.withLock {
            if (initialized) return
            withContext(Dispatchers.IO) {
                try {
                    YoutubeDL.getInstance().init(context)
                    FFmpeg.getInstance().init(context)
                } catch (e: Exception) {
                    throw YtDlpInitException("yt-dlp の初期化に失敗しました: ${e.message}", e)
                }
            }
            initialized = true
        }
    }

    suspend fun version(): String = withContext(Dispatchers.IO) {
        runCatching {
            ensureInit()
            YoutubeDL.getInstance().version(context) ?: "unknown"
        }.getOrElse { "unavailable" }
    }

    /** Pulls the newest yt-dlp release — YouTube changes often enough to need this. */
    suspend fun updateYtDlp(): String = withContext(Dispatchers.IO) {
        ensureInit()
        val status = YoutubeDL.getInstance().updateYoutubeDL(context)
        status?.toString() ?: "UP_TO_DATE"
    }

    /**
     * Runs `ytsearch<N>:<query>`, or resolves [query] as a single video when it
     * carries a YouTube id. `--flat-playlist` keeps the keyword path to a
     * single network round trip instead of resolving every result's formats up
     * front.
     */
    suspend fun search(query: String, limit: Int): List<SearchResult> = withContext(Dispatchers.IO) {
        ensureInit()
        val trimmed = query.trim()
        if (trimmed.isEmpty()) return@withContext emptyList()

        singleVideoId(trimmed)?.let { return@withContext listOf(resolveVideo(it)) }

        val target = if (isUrl(trimmed)) trimmed else "ytsearch$limit:$trimmed"
        val request = YoutubeDLRequest(target)
        request.addOption("--flat-playlist")
        request.addOption("--dump-json")
        request.addOption("--ignore-errors")
        request.applyYouTubeOptions()

        val response = try {
            YoutubeDL.getInstance().execute(request)
        } catch (e: Exception) {
            throw YtDlpDownloadException(explain(e.message.orEmpty()))
        }
        response.out.lineSequence().mapNotNull(::parseEntry).toList()
    }

    /**
     * Full metadata for a single video. Used when a download starts from the
     * browser, where all we have is the URL the page happens to be on.
     */
    suspend fun fetchInfo(url: String): SearchResult = withContext(Dispatchers.IO) {
        ensureInit()
        val request = YoutubeDLRequest(url)
        request.addOption("--dump-single-json")
        request.addOption("--no-playlist")
        request.applyYouTubeOptions()

        val response = try {
            YoutubeDL.getInstance().execute(request)
        } catch (e: Exception) {
            throw YtDlpDownloadException(explain(e.message.orEmpty()))
        }
        val line = response.out.lineSequence().firstOrNull { it.trimStart().startsWith("{") }
            ?: throw YtDlpDownloadException("動画の情報を取得できませんでした")
        parseEntry(line) ?: throw YtDlpDownloadException("動画の情報を解釈できませんでした")
    }

    /**
     * Downloads into [targetDir] as `<videoId>.<ext>` plus a `<videoId>.jpg`
     * thumbnail. Naming by id sidesteps every filename-escaping problem that
     * arbitrary video titles bring with them.
     */
    suspend fun download(
        sourceUrl: String,
        videoId: String,
        targetDir: File,
        kind: MediaKind,
        quality: VideoQuality,
        processId: String,
        onProgress: (Float, Long, String) -> Unit,
    ): DownloadOutcome = withContext(Dispatchers.IO) {
        ensureInit()
        targetDir.mkdirs()

        suspend fun attempt(forceNoToken: Boolean) =
            runDownload(sourceUrl, videoId, targetDir, kind, quality, processId, forceNoToken, onProgress)

        var forceNoToken = false
        var lastError: YtDlpDownloadException

        try {
            return@withContext attempt(forceNoToken)
        } catch (e: YtDlpDownloadException) {
            lastError = e
        }

        // A PO Token that mints successfully can still turn out to be
        // rejected for this particular video's formats (yt-dlp then drops
        // them and reports the same "format not available" as an empty
        // format list would) — that failure mode is impossible to tell apart
        // from a real empty format list without already having the fix in
        // hand, so it is cheaper to just retry once without the token than
        // to diagnose which one happened.
        if (settings.current.usePoToken && "format" in lastError.message.orEmpty().lowercase()) {
            Log.w(TAG, "retrying $videoId without a PO Token after: ${lastError.message}")
            forceNoToken = true
            try {
                return@withContext attempt(forceNoToken)
            } catch (e: YtDlpDownloadException) {
                lastError = e
            }
        }

        // yt-dlp solves YouTube's "n" throttling parameter with its own
        // interpreter, and that interpreter's solver lags behind whenever
        // YouTube reshuffles the challenge — which is a fight this app's
        // client or extractor-arg choices cannot work around. It is a fight
        // yt-dlp itself usually wins within a day or two, so refreshing to
        // whichever release upstream has shipped since and trying once more
        // is the actual fix, not anything short of that.
        val nsigFailure = NSIG_MARKERS.any { it in lastError.message.orEmpty().lowercase() }
        if (nsigFailure) {
            Log.w(TAG, "retrying $videoId after refreshing yt-dlp, following: ${lastError.message}")
            if (runCatching { updateYtDlp() }.isSuccess) {
                settings.update { it.copy(ytDlpUpdatedAt = System.currentTimeMillis()) }
                try {
                    return@withContext attempt(forceNoToken)
                } catch (e: YtDlpDownloadException) {
                    lastError = e
                }
            }
        }

        throw lastError
    }

    private suspend fun runDownload(
        sourceUrl: String,
        videoId: String,
        targetDir: File,
        kind: MediaKind,
        quality: VideoQuality,
        processId: String,
        forceNoToken: Boolean,
        onProgress: (Float, Long, String) -> Unit,
    ): DownloadOutcome {
        val request = YoutubeDLRequest(sourceUrl)
        request.addOption("--no-playlist")
        request.addOption("--no-mtime")
        request.addOption("-o", File(targetDir, "%(id)s.%(ext)s").absolutePath)
        request.addOption("--write-thumbnail")
        request.addOption("--convert-thumbnails", "jpg")
        request.applyYouTubeOptions(forceNoToken)

        when (kind) {
            MediaKind.AUDIO -> {
                request.addOption("-f", "bestaudio/best")
                request.addOption("-x")
                request.addOption("--audio-format", "m4a")
            }

            MediaKind.VIDEO -> {
                val h = quality.maxHeight
                request.addOption(
                    "-f",
                    "bv*[height<=?$h][ext=mp4]+ba[ext=m4a]/bv*[height<=?$h]+ba/b[height<=?$h]/b",
                )
                request.addOption("--merge-output-format", "mp4")
            }
        }

        val response = try {
            YoutubeDL.getInstance().execute(
                request = request,
                processId = processId,
                callback = onProgress,
            )
        } catch (e: Exception) {
            throw YtDlpDownloadException(explain(e.message.orEmpty()))
        }

        if (response.exitCode != 0) {
            throw YtDlpDownloadException(explain(response.err))
        }

        val media = Storage.findMediaFile(targetDir, videoId)
            ?: throw YtDlpDownloadException("ダウンロードは完了しましたが、ファイルが見つかりませんでした")

        return DownloadOutcome(
            mediaFile = media,
            thumbFile = Storage.findThumbnailFile(targetDir, videoId),
            sizeBytes = media.length(),
        )
    }

    fun cancel(processId: String): Boolean = runCatching {
        YoutubeDL.getInstance().destroyProcessById(processId)
    }.getOrElse {
        Log.w(TAG, "failed to cancel process $processId", it)
        false
    }

    /**
     * yt-dlp takes one `youtube:` extractor-arg string, so every knob is
     * collected and joined rather than added separately — a second
     * `--extractor-args youtube:...` would replace the first.
     */
    private suspend fun YoutubeDLRequest.applyYouTubeOptions(forceNoToken: Boolean = false) {
        val current = settings.current

        if (current.useCookies) {
            CookieExporter.current(context)?.let { addOption("--cookies", it.absolutePath) }
        }

        // Solving the nsig ("n challenge") requires an external JavaScript
        // runtime binary; Android has none of the ones yt-dlp looks for on
        // PATH, so the bundled QuickJS binary is pointed to directly. Missing
        // on any ABI where the CI build couldn't produce it, this degrades
        // to yt-dlp's unchanged default behavior.
        qjsPath?.let { addOption("--js-runtimes", "quickjs:${it.absolutePath}") }

        val args = mutableListOf<String>()
        val token = if (current.usePoToken && !forceNoToken) {
            runCatching { poTokens.current() }.getOrNull()
        } else {
            null
        }

        val chosen = current.playerClient.argument ?: "default"
        if (token != null) {
            // The token is for the web client, so web is asked for on top of
            // the chosen clients rather than instead of them: yt-dlp merges
            // the format lists, so the token can only add formats, never take
            // away ones the other clients already found.
            val clients = if ("web" in chosen.split(",")) chosen else "$chosen,web"
            args += "player_client=$clients"
            // The token is minted for the web client and bound to this visitor
            // id, so both have to travel with it or YouTube rejects it.
            args += "po_token=web.gvs+${token.token}"
            args += "visitor_data=${token.visitorData}"
        } else {
            current.playerClient.argument?.let { args += "player_client=$it" }
        }

        if (args.isNotEmpty()) {
            addOption("--extractor-args", "youtube:${args.joinToString(";")}")
        }
    }

    /**
     * The video [text] identifies, if any. Pasted text is rarely a bare URL —
     * share sheets prepend the title, browsers append tracking parameters, and
     * a `&list=` turns a watch link into a playlist — so the id is dug out of
     * whatever arrives and everything around it is discarded.
     *
     * A bare id is accepted too, since that is what a half-pasted URL leaves
     * behind, but only when it looks random rather than typed: plenty of
     * English words are eleven letters long, and treating one as an id would
     * break an ordinary keyword search.
     */
    private fun singleVideoId(text: String): String? {
        YouTubeUrls.videoId(text)?.let { return it }
        if (!BARE_VIDEO_ID.matches(text)) return null
        val random = text.any { it.isDigit() || it == '-' || it == '_' } ||
            (text.any { it.isUpperCase() } && text.any { it.isLowerCase() })
        return if (random) text else null
    }

    /**
     * One video's metadata, by id. Falls back to a placeholder row rather than
     * failing the whole search: extraction is the fragile part of yt-dlp and
     * the download path has retries this one does not, so a row the user can
     * still tap beats an error that ends the interaction.
     */
    private suspend fun resolveVideo(videoId: String): SearchResult =
        runCatching { fetchInfo(YouTubeUrls.watchUrl(videoId)) }
            .getOrElse {
                Log.w(TAG, "could not resolve $videoId, offering it unresolved", it)
                SearchResult(
                    videoId = videoId,
                    title = "この動画 ($videoId)",
                    uploader = "情報を取得できませんでした",
                    durationSec = 0L,
                    viewCount = 0L,
                    unresolved = true,
                )
            }

    private fun isUrl(query: String): Boolean =
        query.startsWith("http://") || query.startsWith("https://")

    private fun parseEntry(rawLine: String): SearchResult? {
        val line = rawLine.trim()
        if (!line.startsWith("{")) return null
        return try {
            val json = JSONObject(line)
            val id = json.optString("id")
            if (id.isBlank() || id == "null") return null
            SearchResult(
                videoId = id,
                title = json.optString("title").ifBlank { "(タイトル不明)" },
                uploader = firstNonBlank(json, "channel", "uploader", "playlist_uploader"),
                durationSec = json.optDouble("duration", 0.0).let { d ->
                    if (d.isNaN() || d < 0) 0L else d.toLong()
                },
                viewCount = json.optLong("view_count", 0L),
            )
        } catch (e: Exception) {
            Log.w(TAG, "unparsable entry", e)
            null
        }
    }

    private fun firstNonBlank(json: JSONObject, vararg keys: String): String? = keys
        .map { json.optString(it) }
        .firstOrNull { it.isNotBlank() && it != "null" }

    /**
     * yt-dlp's final stderr line names the failure, but WARNING lines just
     * above it often carry the actual reason — most notably
     * "... formats have been skipped as they are missing a url. Fix it by
     * adding --extractor-args youtube:formats=missing_pot", which fires
     * exactly when a supplied PO Token was rejected or missing for those
     * formats. Keeping only the last line, as this used to, discarded
     * exactly the detail needed to tell that apart from every other reason
     * "Requested format is not available" can happen.
     */
    private fun explain(stderr: String): String {
        val lines = stderr.lineSequence().map { it.trim() }.filter { it.isNotEmpty() }.toList()
        val errorLine = lines.lastOrNull()?.removePrefix("ERROR: ") ?: "ダウンロードに失敗しました"
        val warnings = lines
            .filter { line ->
                line.startsWith("WARNING:") &&
                    DETAIL_MARKERS.any { it in line.lowercase() }
            }
            .distinct()

        val message = if (warnings.isEmpty()) {
            errorLine
        } else {
            (warnings + errorLine).joinToString("\n")
        }

        val lowered = message.lowercase()
        return when {
            // Despite the wording, this is almost always a missing PO Token
            // rather than a missing account: YouTube mints those via BotGuard
            // to prove the request came from a real client, and cookies say
            // nothing about that. Signing in does not help here.
            "sign in" in lowered || "not a bot" in lowered ->
                "$message\n\nこれはログインの問題ではなく、YouTube の「PO Token」" +
                    "（本物のクライアントからの通信であることの証明）が無いために起きています。" +
                    "ログインしても直りません。\n\n" +
                    "設定タブの「PO Token の生成をテスト」を実行してください。" +
                    "失敗する場合は端末の WebView が古い可能性があるため、Play ストアで" +
                    "「Android System WebView」を更新してみてください。"

            "missing_pot" in lowered || "missing a url" in lowered ->
                "$message\n\n生成した PO Token が、この形式には無効と判断され、除外されています。" +
                    "PO Token 自体の生成には成功していても、渡し方や有効期限の問題で個別の形式が" +
                    "弾かれることがあります。設定タブで PO Token を一旦オフにして試すか、" +
                    "クライアントを「visionos」にして試すと切り分けになります。"

            "cookies" in lowered ->
                "$message\n\n「ホーム」タブで YouTube を開くとセッションが使われるようになります。"

            "unable to extract" in lowered || "player response" in lowered ->
                "$message\n\nYouTube 側の仕様変更の可能性があります。設定タブの「yt-dlp を更新」を試してください。"

            NSIG_MARKERS.any { it in lowered } ->
                "$message\n\nYouTube 側の暗号化方式の変更に yt-dlp がまだ追いついていない状態です。" +
                    "自動で yt-dlp を更新してから再試行しましたが、それでも解決しませんでした。" +
                    "通常は数日以内に yt-dlp 側で修正されるため、時間をおいてから" +
                    "設定タブの「yt-dlp を更新」を試すか、そのまま再ダウンロードしてみてください。"

            else -> message
        }
    }

    private companion object {
        const val TAG = "YtDlpEngine"
        val BARE_VIDEO_ID = Regex("[A-Za-z0-9_-]{11}")

        /** Substrings yt-dlp's own messages use for a failed nsig solve. */
        val NSIG_MARKERS = listOf("n challenge", "nsig")

        /** Warnings worth showing alongside the final error: format and JS-runtime trouble. */
        val DETAIL_MARKERS = listOf("format", "challenge", "runtime", "quickjs", "jsc")
    }
}
