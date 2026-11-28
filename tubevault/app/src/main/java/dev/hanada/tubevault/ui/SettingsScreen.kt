package dev.hanada.tubevault.ui

import androidx.compose.runtime.setValue
import androidx.compose.runtime.remember
import androidx.compose.runtime.mutableStateOf
import androidx.compose.material3.TextButton
import androidx.compose.material3.AlertDialog
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.FilterChip
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dev.hanada.tubevault.core.MediaKind
import dev.hanada.tubevault.core.Storage
import dev.hanada.tubevault.core.VideoQuality
import dev.hanada.tubevault.core.formatBytes
import dev.hanada.tubevault.data.PlayerClient

@OptIn(ExperimentalLayoutApi::class)
@Composable
fun SettingsScreen(
    viewModel: SettingsViewModel,
    snackbarHostState: SnackbarHostState,
    contentPadding: PaddingValues,
    modifier: Modifier = Modifier,
) {
    val settings by viewModel.settings.collectAsStateWithLifecycle()
    val categories by viewModel.categories.collectAsStateWithLifecycle()
    val version by viewModel.ytDlpVersion.collectAsStateWithLifecycle()
    val busy by viewModel.busyMessage.collectAsStateWithLifecycle()
    val storageBytes by viewModel.storageBytes.collectAsStateWithLifecycle()
    val toast by viewModel.toast.collectAsStateWithLifecycle()
    val cookieCount by viewModel.cookieCount.collectAsStateWithLifecycle()
    val signedIn by viewModel.signedIn.collectAsStateWithLifecycle()

    LaunchedEffect(toast) {
        toast?.let {
            snackbarHostState.showSnackbar(it)
            viewModel.consumeToast()
        }
    }

    var showBackupChoice by remember { mutableStateOf(false) }
    var showRestoreConfirm by remember { mutableStateOf(false) }
    var backupWithMedia by remember { mutableStateOf(false) }

    val backupLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.CreateDocument("application/zip"),
    ) { uri -> uri?.let { viewModel.backup(it, backupWithMedia) } }
    val restoreLauncher = rememberLauncherForActivityResult(
        ActivityResultContracts.OpenDocument(),
    ) { uri -> uri?.let(viewModel::restore) }

    if (showBackupChoice) {
        AlertDialog(
            onDismissRequest = { showBackupChoice = false },
            title = { Text("バックアップの内容") },
            text = {
                Text(
                    "「動画も含める」はファイル1つで移行できますが、動画の分だけ大きくなります。\n\n" +
                        "「一覧と設定のみ」を選んだ場合は、新しい端末で復元する前に " +
                        "Android/data/dev.hanada.tubevault/files/${Storage.ROOT_DIR_NAME}/ フォルダを" +
                        "PC などで同じ場所にコピーしておいてください。",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    showBackupChoice = false
                    backupWithMedia = true
                    backupLauncher.launch("YDPlayer-backup-${backupStamp()}-full.zip")
                }) { Text("動画も含める") }
            },
            dismissButton = {
                TextButton(onClick = {
                    showBackupChoice = false
                    backupWithMedia = false
                    backupLauncher.launch("YDPlayer-backup-${backupStamp()}.zip")
                }) { Text("一覧と設定のみ") }
            },
        )
    }

    if (showRestoreConfirm) {
        AlertDialog(
            onDismissRequest = { showRestoreConfirm = false },
            title = { Text("バックアップから復元") },
            text = {
                Text(
                    "今この端末にある一覧・再生記録・設定は、バックアップの内容に置き換わります。" +
                        "復元が終わるとアプリが再起動します。",
                )
            },
            confirmButton = {
                TextButton(onClick = {
                    showRestoreConfirm = false
                    restoreLauncher.launch(arrayOf("application/zip", "application/octet-stream", "*/*"))
                }) { Text("ファイルを選ぶ") }
            },
            dismissButton = {
                TextButton(onClick = { showRestoreConfirm = false }) { Text("キャンセル") }
            },
        )
    }

    // The browser tab is what actually changes the sign-in state, so pick
    // that up whenever this screen becomes visible instead of only once.
    LaunchedEffect(Unit) { viewModel.refresh() }

    Column(
        modifier = modifier
            .fillMaxSize()
            .padding(contentPadding)
            .verticalScroll(rememberScrollState()),
    ) {
        ScreenHeader(title = "設定")

        Column(modifier = Modifier.padding(horizontal = 16.dp)) {

            SettingSection("既定の形式")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                MediaKind.entries.forEach { option ->
                    FilterChip(
                        selected = settings.defaultKind == option,
                        onClick = { viewModel.setDefaultKind(option) },
                        label = { Text(option.label) },
                    )
                }
            }

            SettingSection("既定の画質")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                VideoQuality.entries.forEach { option ->
                    FilterChip(
                        selected = settings.defaultQuality == option,
                        onClick = { viewModel.setDefaultQuality(option) },
                        label = { Text(option.label) },
                    )
                }
            }

            SettingSection("既定の保存先")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                categories.forEach { category ->
                    FilterChip(
                        selected = settings.defaultCategoryId == category.id,
                        onClick = { viewModel.setDefaultCategory(category.id) },
                        label = { Text(category.name) },
                    )
                }
            }

            SettingSection("検索結果の件数")
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(10, 25, 50).forEach { limit ->
                    FilterChip(
                        selected = settings.searchLimit == limit,
                        onClick = { viewModel.setSearchLimit(limit) },
                        label = { Text("$limit 件") },
                    )
                }
            }

            HorizontalDivider(modifier = Modifier.padding(vertical = 20.dp))

            SettingSection("ストレージ")
            Text(
                text = "使用量: ${formatBytes(storageBytes)}",
                style = MaterialTheme.typography.bodyMedium,
            )
            Text(
                text = "保存先: Android/data/dev.hanada.tubevault/files/${Storage.ROOT_DIR_NAME}/",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
            Row(
                modifier = Modifier.padding(top = 12.dp),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedButton(onClick = viewModel::pruneMissing) { Text("不明なファイルを整理") }
                OutlinedButton(onClick = viewModel::refresh) { Text("再計算") }
            }

            HorizontalDivider(modifier = Modifier.padding(vertical = 20.dp))

            SettingSection("機種変更（バックアップと復元）")
            Text(
                text = "フォルダ構成・再生記録・歌詞の修正・設定を1つのファイルにまとめます。" +
                    "新しい端末でこのアプリを入れ、「復元」でそのファイルを選ぶと元どおりになります。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Row(
                modifier = Modifier.padding(top = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                OutlinedButton(onClick = { showBackupChoice = true }, enabled = busy == null) {
                    Text("バックアップを作成")
                }
                OutlinedButton(onClick = { showRestoreConfirm = true }, enabled = busy == null) {
                    Text("復元")
                }
            }
            if (busy != null) {
                Row(
                    modifier = Modifier.padding(top = 8.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(12.dp),
                ) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp))
                    Text(busy.orEmpty(), style = MaterialTheme.typography.bodySmall)
                }
            }

            HorizontalDivider(modifier = Modifier.padding(vertical = 20.dp))

            SettingSection("YouTube のログイン")
            Text(
                text = when {
                    signedIn -> "サインイン済みのセッションを利用中（Cookie ${cookieCount} 件）"
                    cookieCount > 0 -> "未サインインのセッションを利用中（Cookie ${cookieCount} 件）"
                    else -> "まだセッションがありません"
                },
                style = MaterialTheme.typography.bodyMedium,
                color = if (signedIn) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurface,
            )
            Text(
                text = "ログインは基本的に不要です。「Please sign in」で失敗するのは PO Token が" +
                    "無いためで、これは Cookie とは別物なのでログインしても直りません" +
                    "（下の「プレイヤークライアント」で対処します）。年齢制限付きの動画など、" +
                    "本当にアカウントが要る一部の動画でのみ役に立ちます。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
            Text(
                text = "⚠️ ログインするなら、普段使いのアカウントではなく専用のサブアカウントを" +
                    "新規作成してください。自動的な取得は YouTube の規約に反するため、" +
                    "使いすぎるとそのアカウントに確認や制限がかかることがあります。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.error,
                modifier = Modifier.padding(top = 8.dp),
            )
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text("セッションを使う", style = MaterialTheme.typography.bodyMedium, modifier = Modifier.weight(1f))
                Switch(
                    checked = settings.useCookies,
                    onCheckedChange = viewModel::setUseCookies,
                )
            }
            OutlinedButton(
                onClick = viewModel::clearCookies,
                modifier = Modifier.padding(top = 8.dp),
            ) {
                Text("ログイン情報を消す")
            }

            HorizontalDivider(modifier = Modifier.padding(vertical = 20.dp))

            SettingSection("PO Token（自動生成）")
            Text(
                text = "「Please sign in」の本当の原因は PO Token の欠如です。これを端末の" +
                    "WebView 上で自前生成して yt-dlp に渡します。ログインは不要です。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
            )
            Row(
                modifier = Modifier.fillMaxWidth().padding(top = 8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    "PO Token を使う",
                    style = MaterialTheme.typography.bodyMedium,
                    modifier = Modifier.weight(1f),
                )
                Switch(
                    checked = settings.usePoToken,
                    onCheckedChange = viewModel::setUsePoToken,
                )
            }
            Text(
                text = "端末の WebView が古いと、エラーにならず無効なトークンが出ることがあります。" +
                    "下のボタンで実際に生成できるか確認できます。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
            OutlinedButton(
                onClick = viewModel::probePoToken,
                enabled = busy == null,
                modifier = Modifier.padding(top = 8.dp),
            ) {
                Text("PO Token の生成をテスト")
            }

            HorizontalDivider(modifier = Modifier.padding(vertical = 20.dp))

            SettingSection("プレイヤークライアント")
            Text(
                text = "PO Token の生成に成功している間は、この設定は使われません" +
                    "（web クライアントに「トークン不要を優先」のクライアント群を加えて併用します）。" +
                    "生成に失敗したときのフォールバック先です。既定の「トークン不要を優先」は、" +
                    "PO Token を要求しないクライアントを順に試します。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(bottom = 8.dp),
            )
            FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                PlayerClient.entries.forEach { option ->
                    FilterChip(
                        selected = settings.playerClient == option,
                        onClick = { viewModel.setPlayerClient(option) },
                        label = { Text(option.label) },
                    )
                }
            }

            HorizontalDivider(modifier = Modifier.padding(vertical = 20.dp))

            SettingSection("yt-dlp")
            Text(text = "バージョン: $version", style = MaterialTheme.typography.bodyMedium)
            Text(
                text = "YouTube の仕様変更で動画が取得できなくなったときは、まず更新を試してください。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(top = 4.dp),
            )
            Row(
                modifier = Modifier.padding(top = 12.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                OutlinedButton(onClick = viewModel::updateYtDlp, enabled = busy == null) {
                    Text("yt-dlp を更新")
                }
                if (busy != null) {
                    CircularProgressIndicator(modifier = Modifier.size(20.dp))
                    Text(busy.orEmpty(), style = MaterialTheme.typography.bodySmall)
                }
            }

            HorizontalDivider(modifier = Modifier.padding(vertical = 20.dp))

            Text(
                text = "このアプリは個人利用専用です。ダウンロードは YouTube の利用規約に反する場合があります。" +
                    "権利者が許諾していないコンテンツの保存・再配布は行わないでください。",
                style = MaterialTheme.typography.bodySmall,
                color = MaterialTheme.colorScheme.onSurfaceVariant,
                modifier = Modifier.padding(bottom = 32.dp),
            )
        }
    }
}

@Composable
private fun SettingSection(title: String) {
    Text(
        text = title,
        style = MaterialTheme.typography.titleSmall,
        modifier = Modifier.fillMaxWidth().padding(top = 16.dp, bottom = 8.dp),
    )
}

private fun backupStamp(): String =
    java.text.SimpleDateFormat("yyyyMMdd-HHmm", java.util.Locale.US).format(java.util.Date())
