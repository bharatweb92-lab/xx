package com.skydive.assistant

import com.skydive.assistant.brain.PersonalPlan as P
import com.skydive.assistant.brain.LiteCommands
import org.junit.Test
import org.junit.Assert.*
import java.time.ZonedDateTime

class PersonalTest {
    private val now=ZonedDateTime.parse("2027-01-01T12:30:00+05:30[Asia/Kolkata]")
    private fun epoch(t:ZonedDateTime)=t.toInstant().toEpochMilli()
    @Test fun memory(){
        assertEquals("city" to "Jamshedpur",P.fact("Remember my city is Jamshedpur"))
        assertEquals("name" to "Avinash",P.fact("Remember that my name is Avinash."))
        assertEquals("business" to "BharatWeb",P.fact("Remember that I run BharatWeb"))
        assertEquals("city" to "Ranchi",P.fact("Update my city to Ranchi"))
        assertEquals("name" to "Avinash",P.fact("Yaad rakho mera naam Avinash hai"))
        assertNull(P.fact("What is my name?"))
        assertTrue(P.sensitive("remember my password is something"))
    }
    @Test fun relative(){
        assertEquals(P.Reminder("call Rahul",epoch(now.plusMinutes(10))),P.parse("Remind me in 10 minutes to call Rahul",now))
        assertEquals(P.Reminder("take a break",epoch(now.plusHours(2))),P.parse("Remind me to take a break in 2 hours",now))
        assertEquals(P.Reminder("paani piyo",epoch(now.plusMinutes(15))),P.parse("15 minute baad yaad dilana ki paani piyo",now))
    }
    @Test fun dates(){
        assertEquals(epoch(now.plusDays(1).withHour(17).withMinute(0)),P.parse("Remind me tomorrow at 5 PM to pay rent",now)!!.due)
        assertEquals(epoch(now.plusDays(1).withHour(0).withMinute(0)),P.parse("Remind me at 12 am to stretch",now)!!.due)
        assertEquals(epoch(now.plusDays(1).withHour(12).withMinute(0)),P.parse("Remind me at 12 pm to eat",now)!!.due)
        assertEquals(epoch(now.plusDays(1).withHour(18)),P.parse("Kal shaam 6:30 baje yaad dilana ki homework",now)!!.due)
    }
    @Test fun repeat(){
        val r=P.parse("Remind me every Friday at 4 pm to follow up",now)!!
        assertEquals(7,r.days)
        assertEquals(epoch(now.withHour(16).withMinute(0)),r.due)
        assertEquals(epoch(now.plusDays(21).withHour(16).withMinute(0)),P.next(r,now.plusDays(16))!!.due)
        assertEquals(1,P.parse("Roz subah 8 baje yaad dilana ki study",now)!!.days)
        assertNull(P.next(r.copy(days=0),now))
    }
    @Test fun invalid(){
        listOf("Remind me in 0 minutes to call","Remind me at 25:00 to sleep","Remind me today at 10 AM to call","Remind me at 13 PM to study","Remind me tomorrow at 9:99 to leave").forEach { assertNull(it,P.parse(it,now)) }
    }
    @Test fun teaching(){
        assertEquals(3,LiteCommands.routinePlan("brightness 45% then volume 20% then open Chrome")!!.size)
        assertNull(LiteCommands.routinePlan("volume 20% then call Mummy"))
        assertNull(LiteCommands.routinePlan(List(6){"volume 20%"}.joinToString(" then ")))
    }
}
