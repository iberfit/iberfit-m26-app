package cl.iberfit.m26.wear.experience

import android.app.Activity
import android.app.AlertDialog
import android.content.Context
import android.content.res.ColorStateList
import android.graphics.Canvas
import android.graphics.Paint
import android.graphics.Path
import android.graphics.Typeface
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.os.Looper
import android.os.SystemClock
import android.view.Gravity
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView
import cl.iberfit.m26.wear.R
import cl.iberfit.m26.wear.experience.WearExperience.Action
import cl.iberfit.m26.wear.experience.WearExperience.Screen
import cl.iberfit.m26.wear.experience.WearExperience.Sport

/** Native, opt-in view. No service calls, permission requests, intents or transport here.
 * Host must own lifecycle, scope, command delivery, acknowledgements and failure recovery. */
class WearExperienceView(private val activity: Activity, private val dispatch: (WearNavigator.Request) -> Unit, private val requestConnection: () -> Unit, private val onSummaryExit: (() -> Unit)? = null, private val onRecovery:(()->Unit)? = null, authorityMaxAgeMs:Long=WearHostFence.MAX_AGE_MS) : FrameLayout(activity) {
    private val nav=WearNavigator()
    private val fence=WearHostFence(authorityMaxAgeMs)
    private var hostForeground=false
    private var connectionRequested=false
    private var pulse:WearExperience.Pulse?=null
    private val canvasColor=context.getColor(R.color.iberfit_color_canvas)
    private val surface=context.getColor(R.color.iberfit_color_surface_base)
    private val cream=context.getColor(R.color.iberfit_color_text_primary)
    private val muted=context.getColor(R.color.iberfit_color_text_secondary)
    private val gold=context.getColor(R.color.iberfit_color_accent_strong)
    private val danger=context.getColor(R.color.iberfit_color_danger)
    private val scroll=ScrollView(context).apply { isFillViewport=true; isVerticalScrollBarEnabled=false; clipToPadding=false }
    private val column=LinearLayout(context).apply { orientation=LinearLayout.VERTICAL; gravity=Gravity.CENTER; clipToPadding=false }
    private var structural: WearNavigator.Frame?=null
    private var privateVisible=false
    private var timeText: TextView?=null
    private var distanceText: TextView?=null
    private var pulseText: TextView?=null
    private val sportMetricTexts=mutableMapOf<WearAthleticMetrics.Metric,TextView>()
    private var dialog: AlertDialog?=null
    private var dialogToken: Long?=null
    private var lastWidth=0
    private var lastHeight=0
    private var closed=false
    // Only wake for expiry of a visible metric or verified authority. Sensor
    // events render on delivery; no idle 1 Hz loop or background polling.
    private val tick=Runnable { if(!closed) render() }
    init {
        setBackgroundColor(canvasColor)
        scroll.addView(column,FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT))
        addView(scroll,LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.MATCH_PARENT))
        render()
    }
    private fun mainThread()=check(Looper.myLooper()==Looper.getMainLooper())
    fun bindAuthority(authority:WearHostFence.Authority?) { mainThread(); if(closed)return
        if(fence.bind(authority)){ nav.resetAuthority();pulse=null;connectionRequested=false;clearPrivate();render() }
    }
    /** Host calls on resume/pause; each foreground cycle needs fresh evidence. */
    fun setHostForeground(value:Boolean) { mainThread(); if(closed)return
        if(hostForeground!=value){connectionRequested=false;if(!fence.fresh(SystemClock.elapsedRealtime()))clearPrivate()}
        hostForeground=value; reconcileVisibility()
    }
    private fun reconcileVisibility(){
        fence.visible(hostForeground&&isAttachedToWindow&&windowVisibility==View.VISIBLE&&isShown)
        render()
    }
    /** Called by host when the explicit connection check ends, including errors/timeouts. */
    fun connectionCheckEnded(){mainThread();if(closed)return;connectionRequested=false;if(!fence.fresh(SystemClock.elapsedRealtime())){clearPrivate();render()}}
    fun acquireTicket():WearHostFence.Ticket? { mainThread();return if(closed)null else fence.acquire() }
    fun update(ticket:WearHostFence.Ticket,input: WearNavigator.Input,observedAt:Long): Boolean { mainThread(); if(closed||!fence.accepts(ticket,input,observedAt,SystemClock.elapsedRealtime()))return false
        val accepted=nav.update(input); if(accepted){pulse=input.snapshot.pulse;connectionRequested=false;render()};return accepted
    }
    /** Optional composed host entry point. Does not establish account authority. */
    fun updateLinked(ticket:WearHostFence.Ticket,input:WearNavigator.Input,link:WearLinkContract.Input,observedAt:Long):Boolean {
        mainThread(); if(closed)return false
        val combined=WearProjectionBridge.constrain(input,link,SystemClock.elapsedRealtime())?:return false
        return update(ticket,combined,observedAt)
    }
    fun acknowledge(ticket:WearHostFence.Ticket,id: Long, outcome: WearHostFence.Outcome): Boolean { mainThread(); if(closed||outcome==WearHostFence.Outcome.UNKNOWN||!fence.valid(ticket,SystemClock.elapsedRealtime()))return false
        val accepted=nav.acknowledge(id,outcome==WearHostFence.Outcome.APPLIED); if(accepted)render();return accepted
    }
    /** Back never finalizes an activity, even if authority is currently stale. */
    fun back(): Boolean { mainThread(); if(closed)return false; val f=nav.frame(SystemClock.elapsedRealtime()); if(!fence.fresh(SystemClock.elapsedRealtime()))return f.view.screen in setOf(Screen.WORKOUT,Screen.PAUSE); if(Action.BACK !in f.view.actions)return f.view.screen in setOf(Screen.WORKOUT,Screen.PAUSE);act(Action.BACK,f.token);return true }
    private fun clearPrivate(){nav.invalidateCallbacks();removeCallbacks(tick);dialog?.dismiss();dialog=null;dialogToken=null;column.removeAllViews();structural=null;privateVisible=false;timeText=null;distanceText=null;pulseText=null;sportMetricTexts.clear()}
    fun close() { mainThread(); if(closed)return;closed=true;fence.close();nav.resetAuthority();pulse=null;clearPrivate() }
    override fun onAttachedToWindow() { super.onAttachedToWindow();if(!closed)reconcileVisibility() }
    override fun onDetachedFromWindow() { fence.visible(false);clearPrivate();super.onDetachedFromWindow() }
    override fun onWindowVisibilityChanged(visibility:Int){super.onWindowVisibilityChanged(visibility);if(!closed)reconcileVisibility()}
    override fun onVisibilityAggregated(isVisible:Boolean){super.onVisibilityAggregated(isVisible);if(!closed)reconcileVisibility()}
    override fun onSizeChanged(w:Int,h:Int,oldw:Int,oldh:Int) { super.onSizeChanged(w,h,oldw,oldh); if(w>0 && h>0 && (w!=lastWidth || h!=lastHeight)) { lastWidth=w; lastHeight=h; structural=null; if(!closed) post { if(!closed) render() } } }
    private fun dp(v:Int)=(v*resources.displayMetrics.density+0.5f).toInt()
    private fun safeWidth():Int { val w=width.takeIf{it>0}?:resources.displayMetrics.widthPixels; return if(resources.configuration.isScreenRound) (w*.73f).toInt().coerceAtLeast(1) else (w-dp(24)).coerceAtLeast(1) }
    private fun add(v:View, top:Int=5, maxWidth:Int=safeWidth()) { column.addView(v,LinearLayout.LayoutParams(maxWidth,ViewGroup.LayoutParams.WRAP_CONTENT).apply { gravity=Gravity.CENTER_HORIZONTAL; topMargin=dp(top) }) }
    private fun label(text:String,sp:Float,color:Int=cream,bold:Boolean=false)=TextView(context).apply { this.text=text; textSize=sp; setTextColor(color); gravity=Gravity.CENTER; includeFontPadding=false; if(bold) setTypeface(Typeface.DEFAULT,Typeface.BOLD); setLineSpacing(dp(2).toFloat(),1f) }
    private fun title(text:String)=add(label(text,20f,cream,true),4)
    private fun small(text:String,color:Int=muted)=add(label(text,12f,color),5)
    private fun chip(label:String,action:Action,f:WearNavigator.Frame,primary:Boolean=false,sport:Sport?=null) {
        if(action !in f.view.actions) return
        val row=LinearLayout(context).apply {
            orientation=LinearLayout.HORIZONTAL; gravity=if(sport!=null) Gravity.CENTER_VERTICAL else Gravity.CENTER; minimumHeight=dp(48); setPadding(dp(if(sport!=null) 12 else 8),dp(7),dp(if(sport!=null) 12 else 8),dp(7))
            val bg=GradientDrawable().apply { setColor(if(primary) gold else surface); cornerRadius=dp(28).toFloat(); if(action==Action.FINISH) setStroke(dp(1),danger) else if(sport!=null) setStroke(dp(1),0xFF344B3E.toInt()) }
            background=RippleDrawable(ColorStateList.valueOf(if(primary) 0x33000000 else 0x33FFFFFF),bg,null)
            isFocusable=true; isClickable=true; contentDescription=label; accessibilityClassNameButton()
            setOnClickListener { if(action==Action.FINISH) confirmFinish(f.token) else act(action,f.token,sport) }
        }
        sport?.let { row.addView(SportIcon(context,it,if(primary) canvasColor else gold),LinearLayout.LayoutParams(dp(24),dp(24)).apply { marginEnd=dp(6) }) }
        row.addView(label(label,14f,if(primary) canvasColor else if(action==Action.FINISH) danger else cream,true).apply { importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO; if(sport!=null) gravity=Gravity.START or Gravity.CENTER_VERTICAL },LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1f))
        add(row,5)
    }
    private fun homeShortcuts(f:WearNavigator.Frame) {
        // Two independent 48dp targets; at large text sizes preserve the full-width list.
        if(resources.configuration.fontScale>1.15f || safeWidth()<dp(150) || !f.view.actions.containsAll(setOf(Action.HISTORY,Action.CONNECTION))) {
            chip("Historial",Action.HISTORY,f); chip("Conexión",Action.CONNECTION,f); return
        }
        val shortcuts=LinearLayout(context).apply { orientation=LinearLayout.HORIZONTAL; gravity=Gravity.CENTER; setBaselineAligned(false) }
        listOf("Historial" to Action.HISTORY,"Conexión" to Action.CONNECTION).forEachIndexed { index,(name,action) ->
            val button=label(name,12f,cream,true).apply {
                minimumHeight=dp(48); minimumWidth=dp(48); setPadding(dp(3),dp(5),dp(3),dp(5))
                background=RippleDrawable(ColorStateList.valueOf(0x33FFFFFF),GradientDrawable().apply { setColor(surface); cornerRadius=dp(18).toFloat(); setStroke(dp(1),0xFF344B3E.toInt()) },null)
                isClickable=true; isFocusable=true; contentDescription=name
                accessibilityDelegate=object:View.AccessibilityDelegate(){ override fun onInitializeAccessibilityNodeInfo(host:View,info:android.view.accessibility.AccessibilityNodeInfo){ super.onInitializeAccessibilityNodeInfo(host,info); info.className="android.widget.Button" } }
                setOnClickListener { act(action,f.token) }
            }
            shortcuts.addView(button,LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1f).apply { if(index==0) marginEnd=dp(5) })
        }
        add(shortcuts,6)
    }
    // Use a native accessibility delegate rather than a custom gesture-only control.
    private fun LinearLayout.accessibilityClassNameButton() { accessibilityDelegate=object:View.AccessibilityDelegate(){ override fun onInitializeAccessibilityNodeInfo(host:View,info:android.view.accessibility.AccessibilityNodeInfo){ super.onInitializeAccessibilityNodeInfo(host,info); info.className="android.widget.Button" } } }
    private fun act(action:Action,token:Long,sport:Sport?=null,confirmed:Boolean=false) {
        if(closed || !fence.fresh(SystemClock.elapsedRealtime()) || !isAttachedToWindow || activity.isFinishing || activity.isDestroyed) return
        val leavingSummary=nav.frame(SystemClock.elapsedRealtime()).view.screen==Screen.SUMMARY && action in setOf(Action.BACK,Action.HISTORY)
        val result=nav.click(action,token,SystemClock.elapsedRealtime(),sport,confirmed)
        if(!result.accepted) { render(); return }
        render()
        if(leavingSummary) onSummaryExit?.invoke()
        // Exceptions are not acknowledgements: leave mutation latched until host reconciles.
        result.request?.let { request -> try { dispatch(request) } catch (_: Exception) { announceForAccessibility("No se confirmó la acción. Comprueba el teléfono.") } }
    }
    private fun confirmFinish(token:Long) {
        if(!fence.fresh(SystemClock.elapsedRealtime()) || dialog!=null || activity.isFinishing || activity.isDestroyed || closed || !isAttachedToWindow) return
        dialogToken=token
        dialog=AlertDialog.Builder(activity).setTitle("¿Finalizar actividad?").setMessage("Se solicitará el cierre al motor de entrenamiento.")
            .setNegativeButton("Continuar",null).setPositiveButton("Finalizar") { _,_ -> act(Action.FINISH,token,confirmed=true) }
            .create().apply { setOnDismissListener { dialog=null; dialogToken=null }; show() }
    }
    private fun metric(value:String,caption:String,sp:Float):TextView { val v=label(value,sp,cream,true); add(v,5); small(caption); return v }
    private fun metricPair(first:String,firstLabel:String,second:String,secondLabel:String):Pair<TextView,TextView> {
        if(resources.configuration.fontScale>1.15f || safeWidth()<dp(140)) return metric(first,firstLabel,24f) to metric(second,secondLabel,24f)
        val row=LinearLayout(context).apply { orientation=LinearLayout.HORIZONTAL; gravity=Gravity.CENTER; setBaselineAligned(false) }
        fun cell(value:String,name:String):TextView {
            val item=LinearLayout(context).apply { orientation=LinearLayout.VERTICAL; gravity=Gravity.CENTER; setPadding(dp(3),dp(4),dp(3),dp(4)) }
            val text=label(value,21f,cream,true)
            item.addView(text,LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT))
            item.addView(label(name,11f,muted),LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT,ViewGroup.LayoutParams.WRAP_CONTENT))
            row.addView(item,LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1f))
            return text
        }
        val a=cell(first,firstLabel); val b=cell(second,secondLabel); add(row,2); return a to b
    }
    private fun render() {
        if(closed) return
        val now=SystemClock.elapsedRealtime()
        removeCallbacks(tick)
        if(!fence.fresh(now)) {
            if(privateVisible || column.childCount==0) { clearPrivate(); add(ImageView(context).apply { setImageResource(R.drawable.iberfit_brand_mark_2027); adjustViewBounds=true; importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO },0,dp(40)); title("IBERFIT"); small("Actualiza la conexión con tu teléfono.")
                val button=android.widget.Button(context).apply { text="Comprobar conexión"; minHeight=dp(48); isAllCaps=false; setTextColor(canvasColor); backgroundTintList=null
                    background=RippleDrawable(ColorStateList.valueOf(0x33000000),GradientDrawable().apply { setColor(gold);cornerRadius=dp(28).toFloat() },null)
                    setOnClickListener {
                    if(!closed&&hostForeground&&isShown&&isAttachedToWindow&&windowVisibility==View.VISIBLE&&!activity.isFinishing&&!activity.isDestroyed&&!connectionRequested){
                        connectionRequested=true;isEnabled=false
                        try{requestConnection()}catch(_:Exception){connectionRequested=false;isEnabled=true;announceForAccessibility("No se pudo comprobar la conexión.")}
                    }
                }};button.isEnabled=!connectionRequested;add(button)
            }
            return
        }
        val f=nav.frame(now); val v=f.view
        fence.nextWake(now,if(v.screen==Screen.WORKOUT) pulse else null)?.let{delay -> postDelayed(tick,minOf(delay,nav.nextMetricWake(now) ?: delay))}
        if(dialogToken!=null && dialogToken!=f.token) dialog?.dismiss()
        // High-frequency sensor updates do not replace controls or reset scroll/focus.
        val key=f.copy(view=v.copy(time="",distance="",heartRate=if(v.screen==Screen.SUMMARY)v.heartRate else ""), athletic=f.athletic?.let { page -> page.copy(revision=0, primary=emptyList(), secondary=page.secondary.map { it.copy(number="") }) })
        if(structural==key) { timeText?.let{if(it.text.toString()!=v.time)it.text=v.time}; distanceText?.let{if(it.text.toString()!=v.distance)it.text=v.distance}; pulseText?.let{if(it.text.toString()!=v.heartRate)it.text=v.heartRate}; f.athletic?.secondary?.forEach { m -> sportMetricTexts[m.metric]?.let { t -> if(t.text.toString()!=m.number)t.text=m.number } }; return }
        val oldScreen=structural?.view?.screen; val previousScroll=scroll.scrollY
        structural=key; privateVisible=true; column.removeAllViews(); timeText=null; distanceText=null; pulseText=null; sportMetricTexts.clear()
        val pad=if(resources.configuration.isScreenRound) dp(28) else dp(10)
        val compact=v.screen in setOf(Screen.HOME,Screen.SPORTS,Screen.PREPARE,Screen.WORKOUT,Screen.PAUSE,Screen.SUMMARY)
        val top=if(compact) dp(8) else pad
        column.setPadding(0,top,0,if(compact && resources.configuration.isScreenRound) dp(22) else pad)
        when(v.screen) {
            Screen.HOME -> {
                add(ImageView(context).apply { setImageResource(R.drawable.iberfit_brand_mark_2027); scaleType=ImageView.ScaleType.FIT_CENTER; adjustViewBounds=true; importantForAccessibility=View.IMPORTANT_FOR_ACCESSIBILITY_NO },0,dp(32))
                add(label("IBERFIT",18f,cream,true),3)
                chip("Entrenar",Action.SPORTS,f,true); homeShortcuts(f)
            }
            Screen.SPORTS -> { title("Elige actividad"); Sport.entries.forEach { chip(it.title,Action.SELECT_SPORT,f,sport=it) }; chip("Volver",Action.BACK,f) }
            Screen.PREPARE -> {
                f.selected?.let { add(SportIcon(context,it,gold).apply { minimumHeight=dp(28) },0,dp(28)) }
                title(v.title); small(v.status)
                chip("Comenzar",Action.START,f,true); chip("Continuar en teléfono",Action.OPEN_PHONE,f); chip("Volver",Action.BACK,f)
            }
            Screen.WORKOUT -> {
                small(v.title,gold); timeText=metric(v.time,"Tiempo activo",32f)
                val pair=metricPair(v.distance,"Distancia",v.heartRate,"FC · lpm"); distanceText=pair.first; pulseText=pair.second
                chip("Pausa",Action.PAUSE,f,true); chip("Finalizar",Action.FINISH,f); chip("Revisar teléfono",Action.OPEN_PHONE,f)
                small(v.status)
                f.athletic?.secondary?.forEach { m -> sportMetricTexts[m.metric]=metric(m.number,listOf(m.label,m.unit).filter { it.isNotEmpty() }.joinToString(" · "),20f) }
            }
            Screen.PAUSE -> { title(v.title); timeText=metric(v.time,"Tiempo activo",30f); small(v.status); chip("Reanudar",Action.RESUME,f,true); chip("Finalizar",Action.FINISH,f); chip("Revisar teléfono",Action.OPEN_PHONE,f) }
            Screen.SUMMARY -> { title("Actividad finalizada"); val pair=metricPair(v.time,"Tiempo activo",v.distance,"Distancia"); timeText=pair.first; distanceText=pair.second; small("FC media · ${v.heartRate} lpm",cream); small(v.status,gold); chip(if(onSummaryExit!=null) "Nuevo entrenamiento" else "Volver",Action.BACK,f,true); chip("Historial",Action.HISTORY,f) }
            Screen.HISTORY -> {
                title("Historial"); when(f.historyState) {
                    WearNavigator.HistoryState.UNAVAILABLE -> small("Historial no disponible en este dispositivo.")
                    WearNavigator.HistoryState.LOADING -> small("Cargando actividades…")
                    WearNavigator.HistoryState.EMPTY -> small("Aún no hay actividades.")
                    WearNavigator.HistoryState.ERROR -> small("No se pudo consultar el historial.")
                    WearNavigator.HistoryState.READY -> f.history.forEach { item ->
                        val r=LinearLayout(context).apply { orientation=LinearLayout.HORIZONTAL; gravity=Gravity.CENTER_VERTICAL; setPadding(dp(8),dp(8),dp(8),dp(8)); background=GradientDrawable().apply { setColor(surface); cornerRadius=dp(18).toFloat() } }
                        r.addView(SportIcon(context,item.sport,gold),LinearLayout.LayoutParams(dp(22),dp(22)).apply { marginEnd=dp(7) })
                        r.addView(LinearLayout(context).apply { orientation=LinearLayout.VERTICAL; addView(label(item.title,14f,cream,true)); addView(label(item.detail,12f,muted)) },LinearLayout.LayoutParams(0,ViewGroup.LayoutParams.WRAP_CONTENT,1f)); add(r)
                    }
                }; chip("Consultar en teléfono",Action.OPEN_PHONE,f); chip("Volver",Action.BACK,f)
            }
            Screen.CONNECTION -> { title("Tu teléfono"); small(v.status); chip("Autorizar",Action.AUTHORIZE,f,true); chip("Comprobar conexión",Action.RETRY,f); chip("Volver",Action.BACK,f) }
        }
        if(f.recovery && onRecovery!=null) add(android.widget.Button(context).apply {
            text="Comprobar registro";minHeight=dp(48);isAllCaps=false
            setOnClickListener { if(!closed&&fence.fresh(SystemClock.elapsedRealtime())&&nav.frame(SystemClock.elapsedRealtime()).let{it.token==f.token&&it.recovery}) onRecovery.invoke() }
        },6)
        if(f.commandPending&&!f.recovery) small("Esperando confirmación…",gold)
        f.notice?.let { small(it,danger) }
        if(oldScreen==v.screen) scroll.post { if(!closed && fence.fresh(SystemClock.elapsedRealtime()) && structural==key) scroll.scrollTo(0,previousScroll) } else scroll.scrollTo(0,0)
    }
    private class SportIcon(context:Context,private val sport:Sport,private val tint:Int):View(context) {
        private val p=Paint(Paint.ANTI_ALIAS_FLAG).apply { color=tint; style=Paint.Style.STROKE; strokeWidth=1.8f; strokeCap=Paint.Cap.ROUND; strokeJoin=Paint.Join.ROUND }
        init { importantForAccessibility=IMPORTANT_FOR_ACCESSIBILITY_NO }
        override fun onMeasure(w:Int,h:Int) { setMeasuredDimension(resolveSize(suggestedMinimumWidth.coerceAtLeast(1),w),resolveSize(suggestedMinimumHeight.coerceAtLeast(1),h)) }
        override fun onDraw(c:Canvas) { super.onDraw(c); val scale=minOf(width,height)/24f; c.save(); c.translate((width-24*scale)/2,(height-24*scale)/2); c.scale(scale,scale)
            fun line(vararg xy:Float) { val path=Path(); path.moveTo(xy[0],xy[1]); for(i in 2 until xy.size step 2) path.lineTo(xy[i],xy[i+1]); c.drawPath(path,p) }
            when(sport) {
                Sport.WALKING -> { c.drawCircle(12f,4f,2f,p); line(7f,21f,10f,14f,14f,17f,16f,21f); line(10f,14f,12f,8f,16f,12f,20f,13f); line(4f,13f,8f,11f,11f,8f) }
                Sport.RUNNING -> { c.drawCircle(16f,4f,2f,p); line(4f,20f,10f,15f,13f,9f,17f,13f,21f,12f); line(10f,15f,16f,17f,19f,21f); line(4f,10f,9f,7f,13f,9f) }
                Sport.CYCLING -> { c.drawCircle(5f,17f,4f,p); c.drawCircle(19f,17f,4f,p); line(5f,17f,10f,8f,15f,17f,5f,17f); line(15f,17f,18f,5f,21f,5f); line(8f,8f,13f,8f) }
            }; c.restore()
        }
    }
}
