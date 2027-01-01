package com.skydive.assistant.brain

import android.app.SearchManager
import android.content.Context
import android.content.Intent
import android.media.AudioManager
import android.view.KeyEvent

object Metro {
    private const val id="com.metrolist.music"
    fun search(ctx:Context,query:String,play:Boolean):String {
        val actions=if(play) listOf("android.media.action.MEDIA_PLAY_FROM_SEARCH","com.metrolist.music.action.SEARCH")
                    else listOf("com.metrolist.music.action.SEARCH")
        for(action in actions) {
            val intent=Intent(action).setPackage(id).putExtra(SearchManager.QUERY,query)
                .putExtra("android.intent.extra.focus","vnd.android.cursor.item/audio")
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if(runCatching{ ctx.startActivity(intent) }.isSuccess)
                return if(action==actions.first() && play) "Asked MetroList to play “$query”."
                    else "Requested a MetroList search for “$query”."
        }
        return "MetroList search isn't available in this installation. Try Open MetroList."
    }
    fun control(ctx:Context,cmd:String):String {
        val key=when(cmd) {
            "pause"->KeyEvent.KEYCODE_MEDIA_PAUSE
            "resume"->KeyEvent.KEYCODE_MEDIA_PLAY
            "next"->KeyEvent.KEYCODE_MEDIA_NEXT
            "previous"->KeyEvent.KEYCODE_MEDIA_PREVIOUS
            "stop"->KeyEvent.KEYCODE_MEDIA_STOP
            else ->return "Unsupported media control."
        }
        val audio=ctx.getSystemService(AudioManager::class.java) ?: return "Media controls unavailable."
        for(a in listOf(KeyEvent.ACTION_DOWN,KeyEvent.ACTION_UP)) audio.dispatchMediaKeyEvent(KeyEvent(a,key))
        return "Requested $cmd from the active player."
    }
}
