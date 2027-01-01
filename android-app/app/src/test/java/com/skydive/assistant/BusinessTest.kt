package com.skydive.assistant
import com.skydive.assistant.brain.Work as W
import com.skydive.assistant.brain.Record as R
import org.junit.Test
import org.junit.Assert.*
import java.time.YearMonth

class BusinessTest {
    private val client=R("Client","Our Classes",350000L)
    private val payment=R("Payment","our classes",150000L)
    private val rows=listOf(client,payment,R("Expense","Travel",20000),R("Save","Goal",50000))
    @Test fun parse() {
        assertEquals(150050L,W.parse("₹1,500.50"))
        assertEquals(12345600L,W.parse("1,23,456"))
        listOf("-1","0","1.000","1,2","3e6","1000000000").forEach { assertNull(W.parse(it)) }
    }
    @Test fun payments() {
        assertEquals(200000L,W.pending(rows))
        assertNotNull(W.validate(rows,client))
        assertNotNull(W.validate(rows,payment.copy(amount=200001)))
        assertNotNull(W.validate(rows,payment.copy(name="Other")))
        assertNull(W.validate(rows,payment.copy(amount=200000)))
        assertEquals(0L,W.pending(rows+payment.copy(amount=200000)))
    }
    @Test fun transfers(){
        assertEquals(50000L,W.saved(rows))
        assertNotNull(W.validate(rows,R("Withdraw","Goal",50001)))
        assertEquals(0L,W.saved(rows+R("Withdraw","Goal",50000)))
    }
    @Test fun totals(){
        val last=payment.copy(date=payment.date.minusMonths(1))
        val m=YearMonth.from(payment.date)
        assertEquals("Income "+W.money(150000)+"  ·  Expenses "+W.money(20000)+"\nNet "+W.money(130000),W.summary(rows+last,m))
    }
}
