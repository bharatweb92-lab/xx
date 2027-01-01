package com.skydive.assistant.brain

import android.content.Context
import com.skydive.assistant.data.KeyVault
import org.json.JSONArray
import java.time.LocalDate
import java.time.YearMonth
import java.util.UUID
import kotlinx.coroutines.flow.MutableStateFlow

internal data class Record(val kind:String,val name:String,val amount:Long,
    val date:LocalDate=LocalDate.now(),val id:String=UUID.randomUUID().toString())

internal object Work {
    const val goal=5000000L
    val revision=MutableStateFlow(0)
    fun money(n:Long)="₹"+java.text.NumberFormat.getNumberInstance(java.util.Locale("en","IN")).apply {
        minimumFractionDigits=if(n%100==0L) 0 else 2
    }.format(java.math.BigDecimal.valueOf(n,2))
    fun parse(input:String):Long? {
        val text=input.trim().removePrefix("₹").trim()
        if(!Regex("""(?:\d+|\d{1,3},\d{3}|\d{1,2}(?:,\d{2})+,\d{3}|\d{1,3}(?:,\d{3}){2,})(?:\.\d{1,2})?""").matches(text)) return null
        return text.replace(",","").toBigDecimalOrNull()?.takeIf { it.signum()>0 && it.precision()<=11 && it<1000000000.toBigDecimal() }?.movePointRight(2)?.toLong()
    }
    fun List<Record>.total(k:String)=filter { it.kind==k }.sumOf { it.amount }
    fun saved(rows:List<Record>)=rows.total("Save")-rows.total("Withdraw")
    fun paid(rows:List<Record>,name:String)=rows.filter { it.name.equals(name,true) }.total("Payment")
    fun balance(rows:List<Record>,r:Record)=r.amount-paid(rows,r.name)
    fun pending(rows:List<Record>)=rows.filter { it.kind=="Client" }.sumOf { balance(rows,it) }
    fun summary(rows:List<Record>,month:YearMonth=YearMonth.now()):String {
        val m=rows.filter { YearMonth.from(it.date)==month }
        val income=m.total("Payment")+m.total("Income")
        return "Income "+money(income)+"  ·  Expenses "+money(m.total("Expense"))+"\nNet "+money(income-m.total("Expense"))
    }
    fun validate(rows:List<Record>,r:Record):String? {
        val client=rows.find { it.kind=="Client" && it.name.equals(r.name,true) }
        return when {
            rows.size>=2000 -> "Record limit reached."
            r.name.isBlank() || r.name.length>80 -> "Enter a short name or description."
            r.amount<=0 -> "Enter a positive amount."
            r.kind=="Client" && client!=null -> "Client already exists."
            r.kind=="Payment" && client==null -> "Add the client and project price first."
            r.kind=="Payment" && client!=null && r.amount>balance(rows,client) -> "Payment exceeds the remaining balance."
            r.kind=="Withdraw" && r.amount>saved(rows) -> "Insufficient savings."
            else -> null
        }
    }
    private fun prefs(c:Context)=c.getSharedPreferences("nova_work",0)
    @Synchronized fun read(c:Context):List<Record> {
        val blob=prefs(c).getString("book",null) ?: return emptyList()
        val a=JSONArray(KeyVault.read(blob,"work"))
        return List(a.length()){i->val r=a.getJSONArray(i)
            Record(r.getString(0),r.getString(1),r.getLong(2),LocalDate.parse(r.getString(3)),r.getString(4))}
    }
    private fun write(c:Context,rows:List<Record>) {
        val array=JSONArray()
        rows.forEach { array.put(JSONArray().put(it.kind).put(it.name).put(it.amount).put(it.date.toString()).put(it.id)) }
        prefs(c).edit().putString("book",KeyVault.seal(array.toString(),"work")).apply()
        KeyVault.reset()
        revision.value++
    }
    @Synchronized fun remove(c:Context,r:Record):String {
        val rows=read(c)
        if(r.kind=="Client" && paid(rows,r.name)>0) return "Remove linked payments first."
        val rest=rows.filterNot { it.id==r.id }
        if(saved(rest)<0) return "Remove the withdrawal first."
        write(c,rest)
        return "Removed."
    }
    @Synchronized fun add(c:Context,k:String,name:String,input:String):String {
        val r=Record(k,name.trim().replace(Regex("\\s+")," "),parse(input) ?: return "Enter a positive rupee amount with up to two decimal places.")
        val rows=read(c)
        validate(rows,r)?.let { return it }
        write(c,listOf(r)+rows)
        return "Recorded $k · "+r.name+" · "+money(r.amount)
    }
    fun handle(c:Context,text:String):String? {
        val s=text.trim().trimEnd('.','?').replace(Regex("\\s+")," ")
        fun match(pattern:String)=Regex(pattern,RegexOption.IGNORE_CASE).matchEntire(s)?.groupValues
        if(match("(?:show )?(?:my )?(?:savings|bachat kitni hai)")!=null) return money(saved(read(c)))+" saved of ₹50,000."
        if(match("(?:show )?(?:my )?pending payments")!=null) return "Pending payments · "+money(pending(read(c)))
        if(match("(?:show )?(?:my )?(?:this month's earnings|monthly summary)")!=null) return summary(read(c))
        match("""add client (.+) for (.+)""")?.let { return add(c,"Client",it[1],it[2]) }
        match("""(?:i )?received (.+?) from (.+)""")?.let { return add(c,"Payment",it[2],it[1]) }
        match("""(?:i )?spent (.+?) on (.+)""")?.let { return add(c,"Expense",it[2],it[1]) }
        match("""add (.+?) to (?:my )?savings""")?.let { return add(c,"Save","Goal",it[1]) }
        match("""(.+?) se ([₹\d,. ]+) (?:mile|mila)""")?.let { return add(c,"Payment",it[1],it[2]) }
        match("""(.+?) par ([₹\d,. ]+) kharch kiye""")?.let { return add(c,"Expense",it[1],it[2]) }
        if(match("""(?:add client|(?:i )?(?:received|spent)|add .*savings|.*pending payments)\b.*""")!=null)
            return "Try Add client Acme for 3500, Received 1500 from Acme, Spent 200 on travel or Add 500 to savings."
        return null
    }
}
