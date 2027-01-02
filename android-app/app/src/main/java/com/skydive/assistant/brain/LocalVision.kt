package com.skydive.assistant.brain

import android.content.Context
import android.graphics.*
import android.graphics.pdf.PdfRenderer
import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import com.google.mlkit.vision.text.devanagari.DevanagariTextRecognizerOptions
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import com.google.mlkit.nl.translate.*
import kotlinx.coroutines.*
import java.util.concurrent.TimeUnit

object LocalVision {
    private fun scaled(b:Bitmap):Bitmap {
        val scale=1400.0/maxOf(b.width,b.height)
        return if(scale>=1) b else Bitmap.createScaledBitmap(b,(b.width*scale).toInt().coerceAtLeast(1),(b.height*scale).toInt().coerceAtLeast(1),true)
    }
    private fun decode(c:Context,uri:Uri):Bitmap {
        if(android.os.Build.VERSION.SDK_INT>=28) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(c.contentResolver,uri)){decoder,info,_->
                val longest=maxOf(info.size.width,info.size.height)
                if(longest>1600) decoder.setTargetSize(
                    (info.size.width*1600L/longest).toInt().coerceAtLeast(1),
                    (info.size.height*1600L/longest).toInt().coerceAtLeast(1))
                decoder.allocator=ImageDecoder.ALLOCATOR_SOFTWARE
            }
        }
        val opts=BitmapFactory.Options().apply{inJustDecodeBounds=true}
        c.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it,null,opts) }
        opts.inJustDecodeBounds=false
        while(maxOf(opts.outHeight,opts.outWidth)/opts.inSampleSize.coerceAtLeast(1)>1600) opts.inSampleSize=opts.inSampleSize.coerceAtLeast(1)*2
        return requireNotNull(c.contentResolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it,null,opts) })
    }
    private fun analyze(bitmap:Bitmap,hindi:Boolean,objects:Boolean):String {
        val b=scaled(bitmap)
        try {
            val image=InputImage.fromBitmap(b,0)
            if(objects) {
                val client=ImageLabeling.getClient(ImageLabelerOptions.DEFAULT_OPTIONS)
                try {
                    return Tasks.await(client.process(image),45,TimeUnit.SECONDS).take(6).joinToString("\n"){
                        it.text+" · "+(it.confidence*100).toInt()+"%"
                    }.ifBlank { "No confident labels. Try a clearer photo." }
                } finally {client.close()}
            }
            val reader=if(hindi) TextRecognition.getClient(DevanagariTextRecognizerOptions.Builder().build())
                else TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
            try { return Tasks.await(reader.process(image),45,TimeUnit.SECONDS).text.take(16000) }
            finally { reader.close() }
        } finally {if(b!==bitmap) b.recycle()}
    }
    suspend fun scan(c:Context,uri:Uri?,bitmap:Bitmap?,hindi:Boolean,objects:Boolean)=withContext(Dispatchers.IO) {
        if(bitmap!=null) return@withContext analyze(bitmap,hindi,objects)
        requireNotNull(uri)
        val resolver=c.contentResolver
        val mime=resolver.getType(uri).orEmpty()
        if(mime.startsWith("text/")) {
            val chars=CharArray(16000)
            return@withContext requireNotNull(resolver.openInputStream(uri)).bufferedReader().use { reader ->
                var n=0
                while(n<chars.size){val k=reader.read(chars,n,chars.size-n);if(k<=0) break;n+=k}
                String(chars,0,n)
            }
        }
        if(mime=="application/pdf"){
            val text=StringBuilder()
            requireNotNull(resolver.openFileDescriptor(uri,"r")).use { fd->
                PdfRenderer(fd).use { pdf ->
                    for(i in 0 until minOf(5,pdf.pageCount)){
                        ensureActive()
                        pdf.openPage(i).use { page->
                            val factor=1400.0/maxOf(page.width,page.height).coerceAtLeast(1)
                            val b=Bitmap.createBitmap((page.width*factor).toInt().coerceAtLeast(1),(page.height*factor).toInt().coerceAtLeast(1),Bitmap.Config.ARGB_8888)
                            try {
                                b.eraseColor(Color.WHITE)
                                page.render(b,null,null,PdfRenderer.Page.RENDER_MODE_FOR_DISPLAY)
                                text.appendLine(analyze(b,hindi,false))
                            } finally {b.recycle()}
                        }
                        if(text.length>=16000) break
                    }
                }
            }
            return@withContext text.toString().trim().take(16000)
        }
        val b=decode(c,uri)
        try { analyze(b,hindi,objects) } finally {b.recycle()}
    }
    suspend fun translate(text:String,toHindi:Boolean)=withContext(Dispatchers.IO) {
        val from=if(toHindi) "en" else "hi"
        val to=if(toHindi) "hi" else "en"
        val t=Translation.getClient(TranslatorOptions.Builder().setSourceLanguage(from).setTargetLanguage(to).build())
        try {
            Tasks.await(t.downloadModelIfNeeded(),180,TimeUnit.SECONDS)
            text.chunked(2000).map { ensureActive();Tasks.await(t.translate(it),45,TimeUnit.SECONDS) }.joinToString("\n")
        } finally {t.close()}
    }
}
