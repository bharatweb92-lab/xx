package com.skydive.assistant.brain

import android.content.ComponentName
import android.content.Context
import android.media.MediaMetadata
import android.media.session.MediaController
import android.media.session.MediaSessionManager
import android.media.session.PlaybackState
import com.skydive.assistant.notifications.NotificationsListener

object Playback {
    const val METRO="com.metrolist.music"
    fun active(ctx:Context,pkg:String?=null):MediaController?=runCatching {
        val sessions=ctx.getSystemService(MediaSessionManager::class.java)?.getActiveSessions(ComponentName(ctx,NotificationsListener::class.java)).orEmpty()
        sessions.firstOrNull { (pkg==null || it.packageName==pkg) && it.playbackState?.state==PlaybackState.STATE_PLAYING }
    }.getOrNull()
    fun title(c:MediaController?)=listOf(MediaMetadata.METADATA_KEY_TITLE,MediaMetadata.METADATA_KEY_ARTIST)
        .mapNotNull { c?.metadata?.getString(it) }.joinToString(" · ")
    fun control(c:Context,command:String):String {
        val player=active(c) ?: return "Start playback and enable Notification access for media details."
        if(command.startsWith("what")) return title(player).ifBlank{"The player hasn't shared a title."}
        if(command=="repeat song" || command=="shuffle") return "Use the player's repeat or shuffle button."
        val state=player.playbackState ?: return "Playback state unavailable."
        if(state.actions and PlaybackState.ACTION_SEEK_TO == 0L) return "This player doesn't support seeking."
        val seconds=Regex("""\d+""").find(command)?.value?.toLongOrNull() ?: 0L
        val delta=if(command.startsWith("forward") || command.startsWith("skip")) seconds else -seconds
        val end=player.metadata?.getLong(MediaMetadata.METADATA_KEY_DURATION)?.takeIf{it>0} ?: Long.MAX_VALUE
        val pos=if(command.startsWith("restart")) 0L else (state.position+delta*1000).coerceIn(0L,end)
        player.transportControls.seekTo(pos)
        return "Requested position ${pos/1000} seconds."
    }
}
