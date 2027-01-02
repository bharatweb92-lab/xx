package com.skydive.assistant

import com.skydive.assistant.brain.Profile
import com.skydive.assistant.brain.PersonalPlan
import com.skydive.assistant.data.Places
import org.junit.Assert.*
import org.junit.Test
import java.time.ZonedDateTime

class ProfileTest {
    @Test fun periods(){
        assertEquals(listOf("night","night","morning","morning","afternoon","afternoon","evening","evening","night"),
            listOf(0,4,5,11,12,16,17,21,22).map(Profile::slot))
    }
    @Test fun suggestions(){
        assertNull(Profile.best(emptyMap()))
        assertNull(Profile.best(mapOf("study" to 2)))
        assertEquals("study",Profile.best(mapOf("focus" to 3,"study" to 4)))
        assertEquals("focus",Profile.best(mapOf("study" to 3,"focus" to 3)))
    }
    @Test fun excerpt(){
        assertNull(Profile.bookmark(emptyList()))
        assertNull(Profile.bookmark(listOf("user" to "password","assistant" to "sensitive")))
        assertNull(Profile.bookmark(listOf("user" to "hi","assistant" to "OTP 123456")))
        assertEquals("new\nanswer",Profile.bookmark(listOf("user" to "past","assistant" to "old","user" to "new","assistant" to "answer")))
        assertEquals(216,Profile.bookmark(listOf("user" to "a".repeat(90),"assistant" to "b".repeat(180)))?.length)
    }
    @Test fun schedule(){
        val now=ZonedDateTime.parse("2027-01-02T08:30:00+05:30[Asia/Kolkata]")
        val r=PersonalPlan.parse("Remind me daily at 8 am to Daily briefing",now)!!
        assertFalse(r.briefing)
        assertEquals(now.plusDays(1).withMinute(0).toInstant().toEpochMilli(),r.due)
        val next=PersonalPlan.next(r.copy(briefing=true),now.plusDays(4))!!
        assertTrue(next.briefing)
        assertEquals(now.plusDays(5).withMinute(0).toInstant().toEpochMilli(),next.due)
    }
    @Test fun location(){
        assertTrue(Places.valid(100f,60000L))
        assertFalse(Places.valid(150f,100L))
        assertFalse(Places.valid(Float.NaN,100L))
        assertFalse(Places.valid(10f,60001L))
        assertFalse(Places.valid(5f,-1L))
    }
    @Test fun personality(){
        assertEquals(3,Profile.styles.map(Profile::instruction).distinct().size)
        assertEquals(Profile.instruction("Friendly"),Profile.instruction("unknown"))
    }
}
