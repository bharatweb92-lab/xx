package com.skydive.assistant

import com.skydive.assistant.brain.ToolsPlan as P
import com.skydive.assistant.brain.ToolsPlan.Mode
import org.junit.Test
import org.junit.Assert.*

class ToolsTest {
    @Test fun scopedPaste(){
        val ride=P.Handoff("com.rapido.passenger","Station",true,120000)
        assertTrue(ride.accepts(ride.pkg,true,119999))
        assertFalse(ride.accepts(ride.pkg,true,120000))
        assertFalse(ride.accepts("com.ubercab",true,100))
        assertFalse(ride.accepts(ride.pkg,false,100))
        assertFalse(ride.copy(pkg="other").accepts("other",true,0))
        assertEquals(true,P.fill("paste destination"))
        assertEquals(false,P.fill("paste dish"))
        assertNull(P.fill("paste my password"))
    }
    @Test fun hinglish(){
        assertEquals(P.Request(Mode.FOOD,"dosa","Zomato"),P.parse("Zomato se dosa order karo"))
        assertEquals(P.Request(Mode.RIDES,"Sakchi","Rapido"),P.parse("Rapido book karo Sakchi ke liye"))
        assertEquals(P.Request(Mode.FORM,capture=true),P.parse("Explain this form"))
        assertEquals(Mode.PAY,P.parse("पेमेंट करो")?.mode)
        assertEquals(P.Request(Mode.NEAR,"ATM"),P.parse("Mere paas ATM dhundo"))
    }
    @Test fun trip(){
        assertEquals(P.Request(Mode.RIDES,"Tatanagar station","Rapido"),P.parse("Book a Rapido to Tatanagar station"))
        assertEquals(P.Request(Mode.RIDES,"Jubilee Park","Uber"),P.parse("Uber to Jubilee Park"))
        assertEquals(P.Request(Mode.FOOD,"masala dosa","Swiggy"),P.parse("Order masala dosa on Swiggy"))
        assertEquals(Mode.NEAR,P.parse("nearby services")?.mode)
    }
    @Test fun draftOnly(){
        assertEquals(P.Request(Mode.PAY,"example@bank","","45.50"),P.parse("Pay ₹45.50 to example@bank"))
        assertEquals(Mode.PAY,P.parse("Prepare UPI payment")?.mode)
        assertEquals("45.50",P.amount("45.5"))
        assertEquals("0.01",P.amount("0.01"))
        for(a in listOf("0.00","-2","1.234","1e4","10,20","0","99&pa=other","1 2","001")) assertNull(a,P.amount(a))
        assertTrue(P.vpa("example@bank"))
        for(v in listOf("example","name@bank&am=10","two words@bank","name@bank@x")) assertFalse(P.vpa(v))
    }
    @Test fun intentionalCapture(){
        assertTrue(P.parse("Read this screen")!!.capture)
        assertEquals(P.Request(Mode.TRANSLATE,"","Hindi",capture=true),P.parse("Translate this screen to Hindi"))
        assertEquals(P.Request(Mode.TRANSLATE,"नमस्ते","English"),P.parse("Translate नमस्ते to English"))
        assertFalse(P.parse("Scan screenshot")!!.capture)
        for(s in listOf("Note karo pay 100 to x@y","Send a message saying read this screen","Ask Gemini summarize this screen","Type translate this screen","Open YouTube","Search for Hindi songs","Take a screenshot")) assertNull(s,P.parse(s))
    }
    @Test fun tools(){
        for((s,m) in listOf("research solar eclipses" to Mode.RESEARCH,"compare prices for phones" to Mode.COMPARE,
            "clipboard assistant" to Mode.WRITE,"identify an object" to Mode.CAMERA,"summarize a document" to Mode.SUMMARY,
            "help me fill a form" to Mode.FORM)) assertEquals(m,P.parse(s)?.mode)
        assertTrue(P.publicUrl("https://example.org/about"))
        for(s in listOf("http://example.org","https://u:p@example.com","https://localhost","https://127.0.0.1","file:///data","https://example.org/?token=xy"))
            assertFalse(s,P.publicUrl(s))
    }
    @Test fun extracts(){
        val text="A long first sentence. A second sentence on trees. A third sentence on trees. The last sentence is also about trees."
        val result=P.localSummary(text)
        assertEquals(3,result.split("\n\n").size)
        result.split("\n\n").forEach { assertTrue(text.contains(it)) }
    }
}
