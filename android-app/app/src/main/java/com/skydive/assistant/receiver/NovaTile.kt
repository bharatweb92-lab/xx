package com.skydive.assistant.receiver

import android.content.Intent
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import com.skydive.assistant.service.AssistantService
import com.skydive.assistant.state.AssistantBus
import kotlinx.coroutines.*

class NovaTile:TileService(){
    private var updates:Job?=null
    override fun onStartListening(){
        super.onStartListening()
        updates?.cancel()
        updates=CoroutineScope(Dispatchers.Main).launch {
            AssistantBus.serviceRunning.collect { active ->
                qsTile?.apply {
                    state=if(active) Tile.STATE_ACTIVE else Tile.STATE_INACTIVE
                    updateTile()
                }
            }
        }
    }
    override fun onStopListening(){updates?.cancel();super.onStopListening()}
    @Suppress("DEPRECATION")
    override fun onClick(){
        super.onClick()
        if(AssistantBus.serviceRunning.value) AssistantService.stop(this)
        else if(isLocked) unlockAndRun { startNova() } else startNova()
    }
    @Suppress("DEPRECATION")
    private fun startNova(){
        if(android.os.Build.VERSION.SDK_INT>=34) startActivityAndCollapse(AviWidget.control(this,true))
        else startActivityAndCollapse(Intent(this,ControlActivity::class.java).putExtra("start",true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    }
}
