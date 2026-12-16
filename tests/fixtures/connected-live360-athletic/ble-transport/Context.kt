package android.content
import android.content.pm.ApplicationInfo
class Context(debug:Boolean=true){val applicationContext=this;val applicationInfo=ApplicationInfo(if(debug)2 else 0)}
