package android.content
import java.util.concurrent.Executor
class Context { val applicationContext get() = this; val mainExecutor = Executor { it.run() } }
