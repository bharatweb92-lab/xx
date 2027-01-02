package com.skydive.assistant.speech

import android.content.Context
import android.media.*
import android.os.Handler
import android.os.Looper
import com.k2fsa.sherpa.onnx.*
import java.util.concurrent.Executors

/** One worker owns the microphone and native handles. No recordings or network. */
class NovaWake(private val context:Context) {
    private val worker=Executors.newSingleThreadExecutor()
    private val main=Handler(Looper.getMainLooper())
    @Volatile private var epoch=0
    private var model:KeywordSpotter?=null

    private fun load():KeywordSpotter = model ?: KeywordSpotter(context.assets, KeywordSpotterConfig(
        featConfig=FeatureConfig(sampleRate=16000,featureDim=80),
        modelConfig=OnlineModelConfig(
            transducer=OnlineTransducerModelConfig(encoder="wake/encoder.onnx",decoder="wake/decoder.onnx",joiner="wake/joiner.onnx"),
            tokens="wake/tokens.txt",numThreads=1,modelType="zipformer2"),
        keywordsFile="wake/keywords.txt",numTrailingBlanks=1
    )).also { model=it }

    fun stop() { epoch++ }
    fun afterRelease(block:()->Unit) {
        val ticket=++epoch
        if(!worker.isShutdown) worker.execute { main.post { if(ticket==epoch) block() } }
    }
    fun releaseIdle() {
        val ticket=epoch
        if(!worker.isShutdown) worker.execute {
            if(ticket==epoch) { model?.release();model=null }
        }
    }
    fun close() {
        stop()
        worker.execute { model?.release(); model=null }
        worker.shutdown()
    }

    @android.annotation.SuppressLint("MissingPermission")
    fun listen(result:(Boolean)->Unit) {
        val ticket=++epoch
        worker.execute {
            if(ticket!=epoch) return@execute
            val ok=runCatching {
                val spotter=load()
                if(ticket!=epoch) return@runCatching false
                val stream=spotter.createStream()
                try {
                    val mono=AudioFormat.CHANNEL_IN_MONO
                    val pcm=AudioFormat.ENCODING_PCM_16BIT
                    val size=AudioRecord.getMinBufferSize(16000,mono,pcm)
                    check(size>0)
                    val mic=AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION,16000,mono,pcm,maxOf(size*2,8192))
                    try {
                        check(mic.state==AudioRecord.STATE_INITIALIZED && ticket==epoch)
                        mic.startRecording()
                        check(mic.recordingState==AudioRecord.RECORDSTATE_RECORDING)
                        val data=ShortArray(1280)
                        val floats=FloatArray(data.size)
                        while(ticket==epoch) {
                            val n=mic.read(data,0,data.size)
                            check(n>0)
                            for(i in 0 until n) floats[i]=data[i]/32768f
                            stream.acceptWaveform(if(n==data.size) floats else floats.copyOf(n),16000)
                            while(ticket==epoch && spotter.isReady(stream)) {
                                spotter.decode(stream)
                                if(spotter.getResult(stream).keyword.isNotBlank()) return@runCatching true
                            }
                        }
                        false
                    } finally { mic.release() }
                } finally { stream.release() }
            }.getOrDefault(false)
            main.post { if(ticket==epoch) result(ok) }
        }
    }
}
