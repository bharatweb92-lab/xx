package com.skydive.assistant
import com.skydive.assistant.data.BackupEnvelope
import com.skydive.assistant.speech.Health
import org.junit.Test
import org.junit.Assert.*

class HealthTest {
    @Test fun delays(){
        assertEquals(listOf(500L,1000L,2000L,4000L,8000L,8000L),(1..6).map(Health::retryDelay))
        assertEquals(8,Health.silence(true,20))
        assertEquals(12,Health.silence(false,12))
    }
    @Test fun counters(){
        Health.reset();Health.detected(1000);Health.ready(1340);Health.ready(4500)
        assertEquals(340L,Health.readyMs);Health.reset();assertEquals(0,Health.wakes)
    }
    @Test fun encryptedBackup(){
        val pass="test-only password"
        val plain="नमस्ते Nova".toByteArray()
        val file=BackupEnvelope.seal(pass,plain)
        assertArrayEquals(plain,BackupEnvelope.open(pass,file))
        assertTrue(runCatching{BackupEnvelope.open(pass+"x",file)}.isFailure)
        file[40]=(file[40].toInt() xor 1).toByte()
        assertTrue(runCatching{BackupEnvelope.open(pass,file)}.isFailure)
    }
}
