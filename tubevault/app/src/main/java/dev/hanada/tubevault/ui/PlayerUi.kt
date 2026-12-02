package dev.hanada.tubevault.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import androidx.activity.compose.BackHandler
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.tween
import androidx.compose.animation.expandHorizontally
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.shrinkHorizontally
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.interaction.MutableInteractionSource
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.windowInsetsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.AutoAwesome
import androidx.compose.material.icons.filled.Edit
import androidx.compose.material.icons.filled.FastForward
import androidx.compose.material.icons.filled.FastRewind
import androidx.compose.material.icons.filled.Forward30
import androidx.compose.material.icons.filled.Fullscreen
import androidx.compose.material.icons.filled.FullscreenExit
import androidx.compose.material.icons.filled.KeyboardArrowDown
import androidx.compose.material.icons.filled.Pause
import androidx.compose.material.icons.filled.PlayArrow
import androidx.compose.material.icons.filled.Repeat
import androidx.compose.material.icons.filled.RepeatOne
import androidx.compose.material.icons.filled.Replay10
import androidx.compose.material.icons.filled.Shuffle
import androidx.compose.material.icons.filled.SkipNext
import androidx.compose.material.icons.filled.SkipPrevious
import androidx.compose.material.icons.filled.Stop
import androidx.compose.material.icons.filled.Subtitles
import androidx.compose.material.icons.filled.SubtitlesOff
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateListOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Shadow
import androidx.compose.ui.graphics.StrokeJoin
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalConfiguration
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.TextMeasurer
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Constraints
import androidx.compose.ui.unit.Density
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.viewinterop.AndroidView
import androidx.core.view.WindowCompat
import androidx.core.view.WindowInsetsCompat
import androidx.core.view.WindowInsetsControllerCompat
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.media3.common.Player
import androidx.media3.ui.AspectRatioFrameLayout
import androidx.media3.ui.PlayerView
import dev.hanada.tubevault.core.MediaKind
import dev.hanada.tubevault.core.formatDuration
import dev.hanada.tubevault.data.MediaItemEntity
import dev.hanada.tubevault.lyrics.LyricLine
import dev.hanada.tubevault.lyrics.LyricsController
import dev.hanada.tubevault.lyrics.LyricsUiState
import dev.hanada.tubevault.lyrics.currentLyricLineIndex
import dev.hanada.tubevault.playback.PlaybackController
import java.io.File
import kotlin.math.PI
import kotlin.math.abs
import kotlin.math.cos
import kotlin.math.roundToInt
import kotlin.math.sin
import kotlin.random.Random
import kotlinx.coroutines.delay

/** Persistent bar that sits above the bottom navigation while something plays. */
@Composable
fun MiniPlayer(
    controller: PlaybackController,
    modifier: Modifier = Modifier,
) {
    val item by controller.currentItem.collectAsStateWithLifecycle()
    val isPlaying by controller.isPlaying.collectAsStateWithLifecycle()
    val positionMs by controller.positionMs.collectAsStateWithLifecycle()
    val durationMs by controller.durationMs.collectAsStateWithLifecycle()
    val current = item ?: return

    Surface(
        modifier = modifier.fillMaxWidth(),
        color = MaterialTheme.colorScheme.surfaceContainerHigh,
    ) {
        Column {
            // A hairline of progress along the top edge: enough to tell how far
            // in a track is without spending any of the bar's height on it.
            // Drawn by hand rather than with a progress indicator, which
            // insists on its own height and end-cap decorations.
            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .height(2.dp)
                    .background(MaterialTheme.colorScheme.surfaceContainerHighest),
            ) {
                Box(
                    modifier = Modifier
                        .fillMaxWidth(progressFraction(positionMs, durationMs))
                        .fillMaxHeight()
                        .background(MaterialTheme.colorScheme.primary),
                )
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { controller.setExpanded(true) }
                    .padding(start = 10.dp, end = 4.dp, top = 8.dp, bottom = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Thumbnail(
                    model = current.thumbPath?.let { File(it) },
                    durationSec = 0,
                    modifier = Modifier.width(52.dp).height(32.dp),
                )
                Column(modifier = Modifier.weight(1f).padding(horizontal = 10.dp)) {
                    Text(
                        text = current.title,
                        style = MaterialTheme.typography.bodyMedium,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    current.uploader?.let {
                        Text(
                            text = it,
                            style = MaterialTheme.typography.bodySmall,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                IconButton(onClick = controller::togglePlayPause) {
                    Icon(
                        imageVector = if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                        contentDescription = if (isPlaying) "一時停止" else "再生",
                        tint = MaterialTheme.colorScheme.primary,
                    )
                }
                IconButton(onClick = controller::stop) {
                    Icon(
                        imageVector = Icons.Default.Stop,
                        contentDescription = "停止",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }
        }
    }
}

/** Full-screen player, slid up over everything else. */
@Composable
fun FullPlayer(
    controller: PlaybackController,
    lyrics: LyricsController,
    modifier: Modifier = Modifier,
) {
    val expanded by controller.expanded.collectAsStateWithLifecycle()
    val item by controller.currentItem.collectAsStateWithLifecycle()

    AnimatedVisibility(
        visible = expanded && item != null,
        enter = slideInVertically { it } + fadeIn(),
        exit = slideOutVertically { it } + fadeOut(),
        modifier = modifier,
    ) {
        PlayerContent(controller, lyrics)
    }
}

@Composable
private fun PlayerContent(controller: PlaybackController, lyrics: LyricsController) {
    val item by controller.currentItem.collectAsStateWithLifecycle()
    val current = item ?: return

    // Rotating the device is a request for the immersive layout just as much as
    // pressing the button is, so both feed the same flag — otherwise turning
    // the phone sideways would leave a portrait layout stretched across it.
    val rotated = LocalConfiguration.current.orientation == Configuration.ORIENTATION_LANDSCAPE
    var forcedLandscape by rememberSaveable { mutableStateOf(false) }
    val immersive = forcedLandscape || rotated

    LockToLandscape(forcedLandscape)
    HideSystemBars(immersive)

    BackHandler(enabled = true) {
        if (immersive) {
            // Back leaves fullscreen before it leaves the player: dropping
            // straight out of both at once loses the user's place.
            forcedLandscape = false
        } else {
            controller.setExpanded(false)
        }
    }

    if (immersive) {
        ImmersivePlayer(
            controller = controller,
            lyrics = lyrics,
            current = current,
            onExitFullscreen = { forcedLandscape = false },
        )
    } else {
        PortraitPlayer(
            controller = controller,
            lyrics = lyrics,
            current = current,
            onEnterFullscreen = { forcedLandscape = true },
        )
    }
}

// ---------------------------------------------------------------- portrait --

@Composable
private fun PortraitPlayer(
    controller: PlaybackController,
    lyrics: LyricsController,
    current: MediaItemEntity,
    onEnterFullscreen: () -> Unit,
) {
    val player by controller.player.collectAsStateWithLifecycle()
    val positionMs by controller.positionMs.collectAsStateWithLifecycle()
    var showLyricsDialog by remember { mutableStateOf(false) }

    Surface(modifier = Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .windowInsetsPadding(WindowInsets.systemBars),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth().padding(horizontal = 4.dp, vertical = 4.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                IconButton(onClick = { controller.setExpanded(false) }) {
                    Icon(Icons.Default.KeyboardArrowDown, contentDescription = "閉じる")
                }
                Text(
                    text = "再生中",
                    style = MaterialTheme.typography.labelLarge,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    modifier = Modifier.weight(1f),
                )
                IconButton(onClick = { showLyricsDialog = true }) {
                    Icon(
                        imageVector = Icons.Default.Subtitles,
                        contentDescription = "歌詞を検索・修正",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
                IconButton(onClick = controller::stop) {
                    Icon(
                        imageVector = Icons.Default.Stop,
                        contentDescription = "停止",
                        tint = MaterialTheme.colorScheme.onSurfaceVariant,
                    )
                }
            }

            // Artist and song name, from what lyrics are actually being
            // searched for rather than the raw video title — the guess (or
            // the user's own correction) has already had a video title's
            // usual decoration stripped, so it reads like a real credit
            // instead of "Artist - Song (Official Video)".
            val query by lyrics.query.collectAsStateWithLifecycle()
            Column(modifier = Modifier.padding(horizontal = 24.dp, vertical = 4.dp)) {
                Text(
                    text = query?.title?.takeIf { it.isNotEmpty() } ?: current.title,
                    style = MaterialTheme.typography.titleMedium,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = query?.artist?.takeIf { it.isNotEmpty() }
                        ?: current.uploader
                        ?: current.mediaKind.label,
                    style = MaterialTheme.typography.bodyMedium,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.padding(top = 2.dp),
                )
            }

            Box(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(horizontal = 20.dp, vertical = 12.dp),
                contentAlignment = Alignment.Center,
            ) {
                Stage(current = current, player = player, onSkip = controller::skipBy)
            }

            // Takes whatever the picture above and the controls below leave
            // it, rather than sharing a fixed split with the picture — a
            // short song's lyrics should not be stretched to fill space a
            // long one would need to scroll.
            LyricsPanel(
                lyrics = lyrics,
                positionMs = positionMs,
                modifier = Modifier.weight(1f).fillMaxWidth().padding(horizontal = 20.dp),
            )

            Spacer(Modifier.height(12.dp))
            SeekBar(controller = controller, modifier = Modifier.padding(horizontal = 20.dp))
            Spacer(Modifier.height(4.dp))
            TransportRow(controller = controller)
            Spacer(Modifier.height(4.dp))
            ModeRow(
                controller = controller,
                fullscreen = false,
                onToggleFullscreen = onEnterFullscreen,
                modifier = Modifier.padding(horizontal = 28.dp),
            )
            Spacer(Modifier.height(20.dp))
        }
    }

    if (showLyricsDialog) {
        LyricsCorrectionDialog(lyrics = lyrics, onDismiss = { showLyricsDialog = false })
    }
}

/**
 * The picture itself: a video surface, or the artwork standing in for audio.
 *
 * Sized by aspect ratio alone, with no `fillMaxWidth`. Pinning the width would
 * make the ratio derive a height the stage may not have on a short screen and
 * spill over the controls; left free, it takes whichever dimension runs out
 * first and stays inside the space it was given.
 */
@Composable
private fun Stage(current: MediaItemEntity, player: Player?, onSkip: (Long) -> Unit) {
    if (current.mediaKind == MediaKind.VIDEO) {
        Surface(
            modifier = Modifier.aspectRatio(16f / 9f),
            shape = RoundedCornerShape(20.dp),
            color = Color.Black,
            shadowElevation = 12.dp,
        ) {
            VideoSurfaceWithSkipGesture(player = player, onSkip = onSkip, modifier = Modifier.fillMaxSize())
        }
    } else {
        Surface(
            modifier = Modifier.aspectRatio(1f),
            shape = RoundedCornerShape(28.dp),
            color = MaterialTheme.colorScheme.surfaceContainerHigh,
            shadowElevation = 16.dp,
        ) {
            Thumbnail(
                model = current.thumbPath?.let { File(it) },
                durationSec = 0,
                modifier = Modifier.fillMaxSize(),
            )
        }
    }
}

@Composable
private fun VideoSurface(player: Player?, modifier: Modifier = Modifier) {
    AndroidView(
        factory = { context ->
            PlayerView(context).apply {
                useController = false
                resizeMode = AspectRatioFrameLayout.RESIZE_MODE_FIT
                setBackgroundColor(android.graphics.Color.BLACK)
            }
        },
        update = { view -> view.player = player },
        // Portrait and fullscreen each build their own PlayerView; detaching
        // the player on the way out stops the outgoing one from holding on to
        // the video output and leaving the incoming one black.
        onRelease = { view -> view.player = null },
        modifier = modifier,
    )
}

/**
 * A decisive horizontal swipe over the video skips ±15 seconds — a plain
 * button was the other option, but Material's icon set jumps from 10 to 30
 * seconds with no "15" glyph to pair with it, and the gesture needs no
 * screen space of its own. A tap alone (no real horizontal movement) is left
 * to whatever click handler sits on the surface underneath, such as
 * fullscreen's tap-to-toggle-controls.
 */
@Composable
private fun VideoSurfaceWithSkipGesture(
    player: Player?,
    onSkip: (Long) -> Unit,
    modifier: Modifier = Modifier,
) {
    var feedbackMs by remember { mutableStateOf<Long?>(null) }
    val density = LocalDensity.current

    LaunchedEffect(feedbackMs) {
        if (feedbackMs != null) {
            delay(SKIP_FEEDBACK_MS)
            feedbackMs = null
        }
    }

    Box(
        modifier = modifier.pointerInput(Unit) {
            val thresholdPx = with(density) { SWIPE_THRESHOLD_DP.dp.toPx() }
            var totalDrag = 0f
            detectHorizontalDragGestures(
                onDragStart = { totalDrag = 0f },
                onHorizontalDrag = { change, dragAmount ->
                    change.consume()
                    totalDrag += dragAmount
                },
                onDragEnd = {
                    val delta = when {
                        totalDrag > thresholdPx -> SKIP_GESTURE_MS
                        totalDrag < -thresholdPx -> -SKIP_GESTURE_MS
                        else -> null
                    }
                    if (delta != null) {
                        onSkip(delta)
                        feedbackMs = delta
                    }
                },
            )
        },
    ) {
        VideoSurface(player = player, modifier = Modifier.fillMaxSize())

        AnimatedVisibility(
            visible = feedbackMs != null,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.align(Alignment.Center),
        ) {
            val delta = feedbackMs
            if (delta != null) {
                Surface(shape = CircleShape, color = Color.Black.copy(alpha = 0.55f)) {
                    Row(
                        modifier = Modifier.padding(horizontal = 16.dp, vertical = 10.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        Icon(
                            imageVector = if (delta > 0) Icons.Default.FastForward else Icons.Default.FastRewind,
                            contentDescription = null,
                            tint = Color.White,
                        )
                        Text(
                            text = "15秒",
                            color = Color.White,
                            style = MaterialTheme.typography.titleMedium,
                        )
                    }
                }
            }
        }
    }
}

// ------------------------------------------------------------- fullscreen --

@Composable
private fun ImmersivePlayer(
    controller: PlaybackController,
    lyrics: LyricsController,
    current: MediaItemEntity,
    onExitFullscreen: () -> Unit,
) {
    val player by controller.player.collectAsStateWithLifecycle()
    val isPlaying by controller.isPlaying.collectAsStateWithLifecycle()
    val positionMs by controller.positionMs.collectAsStateWithLifecycle()
    val lyricsState by lyrics.state.collectAsStateWithLifecycle()
    val lyricsOffsetMs by lyrics.offsetMs.collectAsStateWithLifecycle()
    val lyricsVisible by lyrics.fullscreenLyricsVisible.collectAsStateWithLifecycle()
    val scatterVisible by lyrics.fullscreenScatterVisible.collectAsStateWithLifecycle()

    var controlsVisible by remember { mutableStateOf(true) }
    var showLyricsDialog by remember { mutableStateOf(false) }

    // Chrome over a video is for reaching, not reading — it goes away on its
    // own while playback continues, and any tap brings it back.
    LaunchedEffect(controlsVisible, isPlaying) {
        if (controlsVisible && isPlaying) {
            delay(CONTROLS_TIMEOUT_MS)
            controlsVisible = false
        }
    }

    Box(
        modifier = Modifier
            .fillMaxSize()
            .background(Color.Black)
            .clickable(
                interactionSource = remember { MutableInteractionSource() },
                indication = null,
            ) { controlsVisible = !controlsVisible },
    ) {
        // Split screen: a card down the left — sized like a navigation map's
        // picture-in-picture card — and the video fits the rest, so neither
        // ever sits on top of the other. The card follows only the show/hide
        // button, not whether lyrics were found: an empty card still keeps
        // that space free, e.g. for a map app floating over it, and it is
        // already in place when lyrics do turn up. Hiding it hands the video
        // the full width.
        Row(modifier = Modifier.fillMaxSize()) {
            AnimatedVisibility(
                visible = lyricsVisible,
                enter = expandHorizontally() + fadeIn(),
                exit = shrinkHorizontally() + fadeOut(),
            ) {
                Surface(
                    shape = RoundedCornerShape(20.dp),
                    color = MaterialTheme.colorScheme.surfaceContainerHigh,
                    modifier = Modifier
                        .fillMaxWidth(FULLSCREEN_LYRICS_WIDTH_FRACTION)
                        .fillMaxHeight()
                        .padding(start = 16.dp, top = 24.dp, bottom = 24.dp, end = 8.dp),
                ) {
                    when (val state = lyricsState) {
                        is LyricsUiState.Synced -> SyncedLyrics(
                            lines = state.lines,
                            positionMs = positionMs,
                            offsetMs = lyricsOffsetMs,
                            onSetOffset = lyrics::setOffset,
                            compact = true,
                        )
                        // Found but untimed: shown whole, since there is no
                        // current line to follow.
                        is LyricsUiState.PlainOnly -> Text(
                            text = state.text,
                            style = MaterialTheme.typography.bodyLarge,
                            color = MaterialTheme.colorScheme.onSurfaceVariant,
                            textAlign = TextAlign.Center,
                            modifier = Modifier
                                .fillMaxSize()
                                .verticalScroll(rememberScrollState())
                                .padding(horizontal = 12.dp, vertical = 24.dp),
                        )
                        LyricsUiState.Loading -> Unit
                        else -> NoLyrics()
                    }
                }
            }

            Box(modifier = Modifier.weight(1f).fillMaxHeight()) {
                if (current.mediaKind == MediaKind.VIDEO) {
                    VideoSurfaceWithSkipGesture(
                        player = player,
                        onSkip = controller::skipBy,
                        modifier = Modifier.fillMaxSize(),
                    )
                } else {
                    Thumbnail(
                        model = current.thumbPath?.let { File(it) },
                        durationSec = 0,
                        modifier = Modifier.align(Alignment.Center).fillMaxHeight(0.7f).aspectRatio(1f),
                    )
                }
                // Drawn over the video only, never the card, and only when the
                // lines are timed — untimed text has no "current" line to drop in.
                val synced = lyricsState as? LyricsUiState.Synced
                if (scatterVisible && synced != null) {
                    FloatingLyrics(
                        lines = synced.lines,
                        positionMs = positionMs - lyricsOffsetMs,
                        modifier = Modifier.fillMaxSize(),
                    )
                }
            }
        }

        AnimatedVisibility(
            visible = controlsVisible,
            enter = fadeIn(),
            exit = fadeOut(),
            modifier = Modifier.fillMaxSize(),
        ) {
            Box(
                modifier = Modifier
                    .fillMaxSize()
                    .background(Color.Black.copy(alpha = 0.45f))
                    .windowInsetsPadding(WindowInsets.systemBars),
            ) {
                Text(
                    text = current.title,
                    style = MaterialTheme.typography.titleMedium,
                    color = Color.White,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier
                        .align(Alignment.TopStart)
                        .padding(horizontal = 24.dp, vertical = 16.dp),
                )
                Column(
                    modifier = Modifier
                        .align(Alignment.BottomCenter)
                        .fillMaxWidth()
                        .padding(horizontal = 16.dp, vertical = 12.dp),
                ) {
                    // Down here, clear of the title along the top edge, with the
                    // seek bar right below so the whole control cluster sits
                    // within one thumb's reach.
                    Row(modifier = Modifier.align(Alignment.End)) {
                        IconButton(
                            onClick = lyrics::toggleFullscreenScatter,
                            modifier = if (scatterVisible) {
                                Modifier.background(Color.White.copy(alpha = 0.25f), CircleShape)
                            } else {
                                Modifier
                            },
                        ) {
                            Icon(
                                imageVector = Icons.Default.AutoAwesome,
                                contentDescription = if (scatterVisible) "歌詞ランダム表示をOFF" else "歌詞ランダム表示をON",
                                tint = if (scatterVisible) Color.White else Color.White.copy(alpha = 0.5f),
                            )
                        }
                        IconButton(onClick = lyrics::toggleFullscreenLyrics) {
                            Icon(
                                imageVector = if (lyricsVisible) {
                                    Icons.Default.Subtitles
                                } else {
                                    Icons.Default.SubtitlesOff
                                },
                                contentDescription = if (lyricsVisible) "歌詞を非表示" else "歌詞を表示",
                                tint = Color.White,
                            )
                        }
                        IconButton(onClick = { showLyricsDialog = true }) {
                            Icon(
                                imageVector = Icons.Default.Edit,
                                contentDescription = "歌詞を検索・修正",
                                tint = Color.White,
                            )
                        }
                        IconButton(onClick = onExitFullscreen) {
                            Icon(
                                imageVector = Icons.Default.FullscreenExit,
                                contentDescription = "全画面を終了",
                                tint = Color.White,
                            )
                        }
                    }
                    SeekBar(controller = controller, onDark = true)
                    TransportRow(controller = controller, onDark = true)
                }
            }
        }
    }

    if (showLyricsDialog) {
        LyricsCorrectionDialog(lyrics = lyrics, onDismiss = { showLyricsDialog = false })
    }
}

// ---------------------------------------------------------------- controls --

@Composable
private fun SeekBar(
    controller: PlaybackController,
    modifier: Modifier = Modifier,
    onDark: Boolean = false,
) {
    val positionMs by controller.positionMs.collectAsStateWithLifecycle()
    val durationMs by controller.durationMs.collectAsStateWithLifecycle()
    var scrubbing by remember { mutableStateOf<Float?>(null) }

    val safeDuration = durationMs.coerceAtLeast(1L)
    val accent = if (onDark) Color.White else MaterialTheme.colorScheme.primary
    val muted = if (onDark) Color.White.copy(alpha = 0.3f) else MaterialTheme.colorScheme.surfaceContainerHighest
    val labelColor = if (onDark) Color.White.copy(alpha = 0.8f) else MaterialTheme.colorScheme.onSurfaceVariant

    Column(modifier = modifier) {
        Slider(
            value = scrubbing ?: progressFraction(positionMs, durationMs),
            onValueChange = { scrubbing = it },
            onValueChangeFinished = {
                scrubbing?.let { controller.seekTo((it * safeDuration).toLong()) }
                scrubbing = null
            },
            colors = SliderDefaults.colors(
                thumbColor = accent,
                activeTrackColor = accent,
                inactiveTrackColor = muted,
            ),
        )
        Row(
            modifier = Modifier.fillMaxWidth().padding(horizontal = 6.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            val shown = scrubbing?.let { (it * safeDuration).toLong() } ?: positionMs
            Text(
                text = formatDuration(shown / 1000),
                style = MaterialTheme.typography.labelMedium,
                color = labelColor,
            )
            Text(
                text = formatDuration(durationMs / 1000),
                style = MaterialTheme.typography.labelMedium,
                color = labelColor,
            )
        }
    }
}

/**
 * Skip, seek and play, sized by how often each is reached for: play is a
 * filled target twice the size of anything else, track skips are tonal discs
 * either side of it, and the ten/thirty second jumps sit outermost as plain
 * glyphs.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun TransportRow(
    controller: PlaybackController,
    modifier: Modifier = Modifier,
    onDark: Boolean = false,
) {
    val isPlaying by controller.isPlaying.collectAsStateWithLifecycle()

    val plain = if (onDark) Color.White.copy(alpha = 0.85f) else MaterialTheme.colorScheme.onSurfaceVariant
    val strong = if (onDark) Color.White else MaterialTheme.colorScheme.onSurface

    Row(
        modifier = modifier.fillMaxWidth().padding(vertical = 8.dp),
        horizontalArrangement = Arrangement.Center,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        GlyphButton(Icons.Default.Replay10, "10秒戻る", plain, 26.dp) { controller.skipBy(-10_000L) }
        Spacer(Modifier.width(6.dp))
        GlyphButton(Icons.Default.SkipPrevious, "前の曲へ", strong, 32.dp, controller::previous)
        Spacer(Modifier.width(10.dp))

        Surface(
            onClick = controller::togglePlayPause,
            shape = CircleShape,
            color = if (onDark) Color.White else MaterialTheme.colorScheme.primary,
            modifier = Modifier.size(72.dp),
        ) {
            Box(contentAlignment = Alignment.Center) {
                Icon(
                    imageVector = if (isPlaying) Icons.Default.Pause else Icons.Default.PlayArrow,
                    contentDescription = if (isPlaying) "一時停止" else "再生",
                    tint = if (onDark) Color.Black else MaterialTheme.colorScheme.onPrimary,
                    modifier = Modifier.size(38.dp),
                )
            }
        }

        Spacer(Modifier.width(10.dp))
        GlyphButton(Icons.Default.SkipNext, "次の曲へ", strong, 32.dp, controller::next)
        Spacer(Modifier.width(6.dp))
        GlyphButton(Icons.Default.Forward30, "30秒進む", plain, 26.dp) { controller.skipBy(30_000L) }
    }
}

/**
 * The settings that stay put — shuffle, repeat, fullscreen. They are kept off
 * the transport row because a mode that persists should not look like an
 * action that fires once.
 */
@Composable
private fun ModeRow(
    controller: PlaybackController,
    fullscreen: Boolean,
    onToggleFullscreen: () -> Unit,
    modifier: Modifier = Modifier,
) {
    val shuffleEnabled by controller.shuffleEnabled.collectAsStateWithLifecycle()
    val repeatMode by controller.repeatMode.collectAsStateWithLifecycle()

    Row(
        modifier = modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        ModeButton(
            icon = Icons.Default.Shuffle,
            description = if (shuffleEnabled) "シャッフルを解除" else "シャッフル再生",
            active = shuffleEnabled,
            onClick = controller::toggleShuffle,
        )
        ModeButton(
            icon = if (repeatMode == Player.REPEAT_MODE_ONE) {
                Icons.Default.RepeatOne
            } else {
                Icons.Default.Repeat
            },
            description = when (repeatMode) {
                Player.REPEAT_MODE_OFF -> "リピート再生"
                Player.REPEAT_MODE_ALL -> "1曲リピート"
                else -> "リピートを解除"
            },
            active = repeatMode != Player.REPEAT_MODE_OFF,
            onClick = controller::cycleRepeat,
        )
        ModeButton(
            icon = if (fullscreen) Icons.Default.FullscreenExit else Icons.Default.Fullscreen,
            description = if (fullscreen) "全画面を終了" else "横画面で全画面表示",
            active = fullscreen,
            onClick = onToggleFullscreen,
        )
    }
}

/**
 * A toggle that reads as on at a glance: filled solid with the app's one
 * accent colour when active, bare when not — the same treatment the big
 * play/pause button uses, rather than the muted container tone this used to
 * sit at, which read too close to the inactive state to tell apart.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ModeButton(
    icon: ImageVector,
    description: String,
    active: Boolean,
    onClick: () -> Unit,
) {
    Surface(
        onClick = onClick,
        shape = CircleShape,
        color = if (active) {
            MaterialTheme.colorScheme.primary
        } else {
            MaterialTheme.colorScheme.surfaceContainerHigh
        },
        modifier = Modifier.size(44.dp),
    ) {
        Box(contentAlignment = Alignment.Center) {
            Icon(
                imageVector = icon,
                contentDescription = description,
                tint = if (active) {
                    MaterialTheme.colorScheme.onPrimary
                } else {
                    MaterialTheme.colorScheme.onSurfaceVariant
                },
                modifier = Modifier.size(22.dp),
            )
        }
    }
}

@Composable
private fun GlyphButton(
    icon: ImageVector,
    description: String,
    tint: Color,
    size: Dp,
    onClick: () -> Unit,
) {
    IconButton(onClick = onClick, modifier = Modifier.size(size + 20.dp)) {
        Icon(
            imageVector = icon,
            contentDescription = description,
            tint = tint,
            modifier = Modifier.size(size),
        )
    }
}

// ------------------------------------------------------------------ lyrics --

/**
 * Lyrics in the space below the picture, rather than over it — several lines
 * at once so the song reads as a whole, with the line playing right now
 * carried in white.
 *
 * Always occupies its slot even with nothing to show, so layout does not
 * shift when lyrics show up mid-song or disappear on a track change. Only
 * timestamped lines qualify: a plain (unsynced) result cannot track playback,
 * so it is left to [LyricsCorrectionDialog] to display in full.
 *
 * A tap re-syncs the lyrics to the video instead of seeking it. Downloaded
 * video rarely starts where the lyrics database assumed — an intro, a
 * trimmed opening, a live take — so the timestamps can sit seconds away from
 * what is actually being sung. Tapping the line being sung right now says
 * "this line is here", which is recorded as an offset between the two clocks
 * and applied to every line from then on: the tapped line turns white
 * immediately and the lyrics carry on advancing from there in step with the
 * song. Playback itself is never touched, so the picture keeps running
 * exactly where it was.
 */
@Composable
private fun LyricsPanel(
    lyrics: LyricsController,
    positionMs: Long,
    modifier: Modifier = Modifier,
) {
    val state by lyrics.state.collectAsStateWithLifecycle()
    val offsetMs by lyrics.offsetMs.collectAsStateWithLifecycle()
    Box(modifier = modifier, contentAlignment = Alignment.Center) {
        when (val s = state) {
            is LyricsUiState.Synced -> SyncedLyrics(
                lines = s.lines,
                positionMs = positionMs,
                offsetMs = offsetMs,
                onSetOffset = lyrics::setOffset,
            )
            LyricsUiState.NotFound -> NoLyrics()
            else -> Unit
        }
    }
}

@Composable
private fun SyncedLyrics(
    lines: List<LyricLine>,
    positionMs: Long,
    offsetMs: Long,
    onSetOffset: (Long) -> Unit,
    compact: Boolean = false,
) {
    // Shifting the position the lines are looked up by — rather than the
    // timestamps themselves — keeps one adjustable number in play and leaves
    // the fetched lyrics untouched.
    val effectivePositionMs = positionMs - offsetMs
    val active = remember(lines, effectivePositionMs) { currentLyricLineIndex(lines, effectivePositionMs) }
    val listState = rememberLazyListState()

    // A line's resting place is a third of the way down rather than at the
    // top, so the lines about to be sung stay on screen ahead of the one
    // being sung.
    suspend fun scrollTo(index: Int) {
        if (index < 0) return
        val viewport = listState.layoutInfo.viewportSize.height
        listState.animateScrollToItem(index, -viewport / 3)
    }

    LaunchedEffect(active) { scrollTo(active) }

    LazyColumn(
        state = listState,
        modifier = Modifier.fillMaxSize(),
        horizontalAlignment = Alignment.CenterHorizontally,
        // Lets the first and last lines reach the same resting place every
        // other line does, instead of jamming against the panel edge.
        contentPadding = PaddingValues(vertical = 48.dp),
    ) {
        itemsIndexed(lines) { index, line ->
            val current = index == active
            Text(
                text = line.text,
                // The fullscreen side card is a quarter of the width, so it
                // steps every line down a size to keep wrapping to a minimum.
                style = when {
                    current && compact -> MaterialTheme.typography.titleLarge
                    current -> MaterialTheme.typography.headlineSmall
                    compact -> MaterialTheme.typography.bodyLarge
                    else -> MaterialTheme.typography.titleMedium
                },
                fontWeight = if (current) FontWeight.Bold else FontWeight.Normal,
                color = if (current) Color.White else MaterialTheme.colorScheme.onSurfaceVariant.copy(alpha = 0.5f),
                textAlign = TextAlign.Center,
                // Clickable outside the padding, so the gap between lines
                // belongs to a line rather than to nothing — a lyric is a
                // short target to hit while the list is moving.
                modifier = Modifier
                    .fillMaxWidth()
                    .clickable { onSetOffset(positionMs - line.timeMs) }
                    .padding(horizontal = if (compact) 12.dp else 0.dp, vertical = if (compact) 8.dp else 10.dp),
            )
        }
    }
}


/** Lets the user correct the artist/title lyrics are searched for, and shows what was found. */
@Composable
private fun LyricsCorrectionDialog(lyrics: LyricsController, onDismiss: () -> Unit) {
    val query by lyrics.query.collectAsStateWithLifecycle()
    val state by lyrics.state.collectAsStateWithLifecycle()
    var artist by remember(query) { mutableStateOf(query?.artist.orEmpty()) }
    var title by remember(query) { mutableStateOf(query?.title.orEmpty()) }

    AlertDialog(
        onDismissRequest = onDismiss,
        title = { Text("歌詞") },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(8.dp)) {
                OutlinedTextField(
                    value = artist,
                    onValueChange = { artist = it },
                    label = { Text("アーティスト") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                OutlinedTextField(
                    value = title,
                    onValueChange = { title = it },
                    label = { Text("曲名") },
                    singleLine = true,
                    modifier = Modifier.fillMaxWidth(),
                )
                Text(
                    text = when (state) {
                        LyricsUiState.Idle -> ""
                        LyricsUiState.Loading -> "検索中..."
                        is LyricsUiState.Synced -> "同期歌詞が見つかりました。動画・再生画面の上に表示されます。"
                        is LyricsUiState.PlainOnly -> "歌詞は見つかりましたが、タイミング情報がないため上には表示できません。下に全文を表示します。"
                        LyricsUiState.NotFound -> "歌詞が見つかりませんでした。アーティスト名・曲名を修正して再検索してください。"
                    },
                    style = MaterialTheme.typography.bodySmall,
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
                val plain = (state as? LyricsUiState.PlainOnly)?.text
                if (plain != null) {
                    Text(
                        text = plain,
                        style = MaterialTheme.typography.bodySmall,
                        modifier = Modifier
                            .heightIn(max = 180.dp)
                            .verticalScroll(rememberScrollState()),
                    )
                }
            }
        },
        confirmButton = {
            TextButton(onClick = { lyrics.applyCorrection(artist, title) }) {
                Text("再検索")
            }
        },
        dismissButton = {
            TextButton(onClick = onDismiss) { Text("閉じる") }
        },
    )
}

// ------------------------------------------------------------------ window --

/**
 * Forces landscape while [locked], and hands the orientation back to the
 * system on the way out — including when the player is dismissed mid-rotation,
 * which is why this is a disposable rather than a one-shot call.
 */
@Composable
private fun LockToLandscape(locked: Boolean) {
    val activity = LocalView.current.context.findActivity()
    if (activity != null) {
        DisposableEffect(locked) {
            activity.requestedOrientation = if (locked) {
                ActivityInfo.SCREEN_ORIENTATION_SENSOR_LANDSCAPE
            } else {
                ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            }
            onDispose {
                activity.requestedOrientation = ActivityInfo.SCREEN_ORIENTATION_UNSPECIFIED
            }
        }
    }
}

@Composable
private fun HideSystemBars(hidden: Boolean) {
    val view = LocalView.current
    val activity = view.context.findActivity()
    if (activity != null) {
        DisposableEffect(hidden) {
            val insets = WindowCompat.getInsetsController(activity.window, view)
            if (hidden) {
                insets.systemBarsBehavior =
                    WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE
                insets.hide(WindowInsetsCompat.Type.systemBars())
            } else {
                insets.show(WindowInsetsCompat.Type.systemBars())
            }
            onDispose { insets.show(WindowInsetsCompat.Type.systemBars()) }
        }
    }
}

internal tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

private fun progressFraction(positionMs: Long, durationMs: Long): Float =
    (positionMs.toFloat() / durationMs.coerceAtLeast(1L)).coerceIn(0f, 1f)

private const val CONTROLS_TIMEOUT_MS = 3_500L

/** About the share of a landscape screen a navigation map's floating card takes. */
private const val FULLSCREEN_LYRICS_WIDTH_FRACTION = 0.28f

/** Placeholder for a lyrics area with nothing to show. */
@Composable
private fun NoLyrics() {
    Box(modifier = Modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Text(
            text = "No Lyrics",
            style = MaterialTheme.typography.titleMedium,
            color = MaterialTheme.colorScheme.onSurfaceVariant,
        )
    }
}
private const val SKIP_GESTURE_MS = 15_000L
private const val SKIP_FEEDBACK_MS = 600L
private const val SWIPE_THRESHOLD_DP = 56

private enum class FloatStyle { HORIZONTAL, VERTICAL, DIAGONAL }

/**
 * One scattered line, already measured and placed. [center] is where its
 * middle sits in the frame, and [bounds] is the area it covers once rotated
 * and padded by [FLOAT_GAP] — what later lines are kept clear of.
 */
private class FloatingLine(
    val id: Long,
    val shaped: String,
    val style: FloatStyle,
    val rotation: Float,
    val sizeSp: Float,
    val widthPx: Int,
    val heightPx: Int,
    val center: Offset,
    val bounds: Rect,
)

/**
 * Fullscreen's take on lyrics: each line drifts in at a random spot — set
 * horizontally, stacked vertically, or tilted — then fades away, the way the
 * Music Lyrics PWA scatters them. Kept deliberately faint, since in fullscreen
 * the video is the point and the lyrics are only ever an accent over it.
 * Draws no pointer input of its own, so taps and swipes fall straight through
 * to the video underneath.
 *
 * Every line is measured before it is placed, so it is shrunk until its
 * rotated footprint fits the frame and then positioned only where it clears
 * the lines already on screen — nothing runs off an edge or lands on top of
 * the previous line.
 */
@Composable
private fun FloatingLyrics(
    lines: List<LyricLine>,
    positionMs: Long,
    modifier: Modifier = Modifier,
) {
    val active = remember(lines, positionMs) { currentLyricLineIndex(lines, positionMs) }
    val shown = remember(lines) { mutableStateListOf<FloatingLine>() }
    var nextId by remember { mutableStateOf(0L) }
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current

    BoxWithConstraints(modifier = modifier) {
        val frame = Size(constraints.maxWidth.toFloat(), constraints.maxHeight.toFloat())

        LaunchedEffect(lines, active) {
            val text = lines.getOrNull(active)?.text?.trim().orEmpty()
            if (text.isEmpty()) return@LaunchedEffect
            while (shown.size >= FLOAT_MAX_VISIBLE) shown.removeAt(0)
            var placed = placeFloatingLine(nextId, text, frame, density, measurer, shown.map { it.bounds })
            // Nowhere clear left: let the oldest line go early rather than
            // overlap it or drop the new one.
            while (placed == null && shown.isNotEmpty()) {
                shown.removeAt(0)
                placed = placeFloatingLine(nextId, text, frame, density, measurer, shown.map { it.bounds })
            }
            placed?.let {
                nextId++
                shown += it
            }
        }

        shown.forEach { line ->
            key(line.id) {
                FloatingLineText(line = line, onExpired = { shown.remove(line) })
            }
        }
    }
}

@Composable
private fun FloatingLineText(line: FloatingLine, onExpired: () -> Unit) {
    val fade = remember { Animatable(0f) }
    LaunchedEffect(line.id) {
        fade.animateTo(FLOAT_ALPHA, tween(durationMillis = 800))
        delay(FLOAT_HOLD_MS)
        fade.animateTo(0f, tween(durationMillis = 1_200))
        onExpired()
    }

    val density = LocalDensity.current
    val strokePx = with(density) { FLOAT_OUTLINE_WIDTH.toPx() }
    val base = floatingTextStyle(line.sizeSp, line.style)

    // The outline is the same text drawn twice — a black stroke underneath,
    // the white fill on top — so the edge holds against any frame, light
    // or dark. The stroke layer also casts its own black shadow, which
    // softens that edge into a blur instead of a hard cut-out line.
    Box(
        modifier = Modifier
            .offset {
                IntOffset(
                    (line.center.x - line.widthPx / 2f).roundToInt(),
                    (line.center.y - line.heightPx / 2f).roundToInt(),
                )
            }
            .width(with(density) { line.widthPx.toDp() })
            .graphicsLayer {
                alpha = fade.value
                rotationZ = line.rotation
            },
    ) {
        Text(
            text = line.shaped,
            color = Color.Black,
            style = base.copy(
                drawStyle = Stroke(width = strokePx, join = StrokeJoin.Round),
                shadow = Shadow(color = Color.Black, blurRadius = FLOAT_OUTLINE_BLUR),
            ),
        )
        Text(text = line.shaped, color = Color.White, style = base)
    }
}

private fun floatingTextStyle(sizeSp: Float, style: FloatStyle) = TextStyle(
    fontSize = sizeSp.sp,
    lineHeight = (sizeSp * if (style == FloatStyle.VERTICAL) 1.05f else 1.25f).sp,
    fontWeight = FontWeight.ExtraBold,
    textAlign = TextAlign.Center,
)

/**
 * Finds a spot for [text], or null when the frame has no clear room for it.
 *
 * Each attempt picks a style, then shrinks the font until the line's rotated
 * footprint fits the frame (a long line stacked upright would otherwise be
 * taller than the screen), then tries a random centre inside the margin. A
 * spot is rejected if it touches a line in [occupied] or — for the first
 * attempts — the middle of the frame, where a video's subject usually sits.
 */
private fun placeFloatingLine(
    id: Long,
    text: String,
    frame: Size,
    density: Density,
    measurer: TextMeasurer,
    occupied: List<Rect>,
): FloatingLine? {
    val gap = with(density) { FLOAT_GAP.toPx() }
    val maxLineWidth = minOf(frame.width * 0.7f, with(density) { FLOAT_MAX_LINE_WIDTH.toPx() })
    val centreZone = Rect(frame.width * 0.3f, frame.height * 0.3f, frame.width * 0.7f, frame.height * 0.7f)

    repeat(FLOAT_PLACE_ATTEMPTS) { attempt ->
        val style = when {
            // Stacked one character per row, a long line is taller than any screen.
            text.length > FLOAT_VERTICAL_MAX_CHARS -> listOf(FloatStyle.HORIZONTAL, FloatStyle.DIAGONAL).random()
            else -> FloatStyle.entries.random()
        }
        val shaped = if (style == FloatStyle.VERTICAL) {
            text.filterNot { it.isWhitespace() }.toList().joinToString("\n")
        } else {
            text
        }
        val rotation = when (style) {
            FloatStyle.DIAGONAL -> (Random.nextFloat() * 14f + 10f) * if (Random.nextBoolean()) 1f else -1f
            else -> 0f
        }
        val radians = rotation * PI.toFloat() / 180f
        val cosA = abs(cos(radians))
        val sinA = abs(sin(radians))

        var sizeSp = Random.nextInt(26, 43).toFloat()
        while (sizeSp >= FLOAT_MIN_SP) {
            val constraints = if (style == FloatStyle.VERTICAL) {
                Constraints()
            } else {
                Constraints(maxWidth = maxLineWidth.toInt())
            }
            val size = measurer.measure(
                text = AnnotatedString(shaped),
                style = floatingTextStyle(sizeSp, style),
                constraints = constraints,
            ).size
            val width = size.width + 2
            val height = size.height
            val boundsW = width * cosA + height * sinA + 2 * gap
            val boundsH = width * sinA + height * cosA + 2 * gap
            if (boundsW <= frame.width && boundsH <= frame.height) {
                val cx = Random.nextFloat() * (frame.width - boundsW) + boundsW / 2f
                val cy = Random.nextFloat() * (frame.height - boundsH) + boundsH / 2f
                val bounds = Rect(cx - boundsW / 2f, cy - boundsH / 2f, cx + boundsW / 2f, cy + boundsH / 2f)
                val clear = occupied.none { it.overlaps(bounds) } &&
                    (attempt >= FLOAT_CENTRE_AVOID_ATTEMPTS || !centreZone.overlaps(bounds))
                if (clear) {
                    return FloatingLine(
                        id = id,
                        shaped = shaped,
                        style = style,
                        rotation = rotation,
                        sizeSp = sizeSp,
                        widthPx = width,
                        heightPx = height,
                        center = Offset(cx, cy),
                        bounds = bounds,
                    )
                }
                return@repeat
            }
            sizeSp *= 0.9f
        }
    }
    return null
}

private const val FLOAT_MAX_VISIBLE = 3
private const val FLOAT_ALPHA = 0.6f
private val FLOAT_OUTLINE_WIDTH = 4.dp
private const val FLOAT_OUTLINE_BLUR = 28f
private const val FLOAT_HOLD_MS = 4_500L
private const val FLOAT_VERTICAL_MAX_CHARS = 14
private const val FLOAT_MIN_SP = 16f
private const val FLOAT_PLACE_ATTEMPTS = 40
private const val FLOAT_CENTRE_AVOID_ATTEMPTS = 25
private val FLOAT_GAP = 16.dp
private val FLOAT_MAX_LINE_WIDTH = 420.dp
