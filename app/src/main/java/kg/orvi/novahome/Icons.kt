package kg.orvi.novahome

/** Тонкие векторные иконки для известных приложений. Остальные — буква в кружке. */
object Icons {
    private val dialers = listOf("com.samsung.android.dialer", "com.google.android.dialer", "com.android.dialer")
    private val cameras = listOf("com.sec.android.app.camera", "com.google.android.GoogleCamera", "com.android.camera")
    private val galleries = listOf("com.sec.android.gallery3d", "com.google.android.apps.photos")
    private val telegrams = listOf("org.telegram.messenger", "org.telegram.messenger.web", "org.thunderdog.challegram", "org.telegram.plus")
    private val browsers = listOf("com.android.chrome", "com.sec.android.app.sbrowser", "org.mozilla.firefox")
    private val terminals = listOf("com.termux")

    private val map: List<Pair<List<String>, Int>> = listOf(
        dialers to R.drawable.ic_phone,
        cameras to R.drawable.ic_camera,
        galleries to R.drawable.ic_gallery,
        telegrams to R.drawable.ic_send,
        browsers to R.drawable.ic_web,
        terminals to R.drawable.ic_term,
        listOf("com.instagram.android") to R.drawable.ic_insta,
        listOf("com.samsung.android.messaging", "com.google.android.apps.messaging", "com.whatsapp") to R.drawable.ic_chat,
        listOf("com.google.android.youtube", "app.revanced.android.youtube") to R.drawable.ic_play,
        listOf("com.spotify.music", "com.google.android.apps.youtube.music", "com.yandex.music", "ru.yandex.music") to R.drawable.ic_music,
        listOf("com.android.settings") to R.drawable.ic_gear,
        listOf("com.sec.android.app.clockpackage", "com.google.android.deskclock") to R.drawable.ic_alarm,
        listOf("com.google.android.gm", "com.samsung.android.email.provider") to R.drawable.ic_mail
    )

    fun forPackage(pkg: String): Int? = map.firstOrNull { pkg in it.first }?.second

    /** Док по умолчанию: телефон, камера, галерея, Telegram, браузер, Termux. */
    fun defaultDock(apps: List<AppEntry>): List<String> =
        listOf(dialers, cameras, galleries, telegrams, browsers, terminals).map { group ->
            group.firstNotNullOfOrNull { pkg -> apps.firstOrNull { it.component.packageName == pkg }?.key } ?: ""
        }
}
