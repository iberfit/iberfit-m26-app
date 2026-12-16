package androidx.health.services.client.data
import java.time.Duration
class Availability(val id:Int=0)
class DataType<A,B> { companion object { val HEART_RATE_BPM=DataType<Double,Sample>() } }
class Sample(val value:Double,val timeDurationFromBoot:Duration)
class Metrics(private val points:List<Sample>) { @Suppress("UNUSED_PARAMETER") fun getData(type:DataType<Double,Sample>)=points }
enum class ExerciseState(val isEnded:Boolean=false) { ACTIVE, USER_PAUSED, ENDED(true) }
class StateInfo(val state:ExerciseState)
class ExerciseUpdate(state:ExerciseState,points:List<Sample> = emptyList()) { val exerciseStateInfo=StateInfo(state);val latestMetrics=Metrics(points) }
class ExerciseLapSummary
enum class ExerciseType { UNKNOWN, WORKOUT }
object ExerciseTrackedStatus { const val NO_EXERCISE_IN_PROGRESS=1; const val OWNED_EXERCISE_IN_PROGRESS=2; const val OTHER_APP_IN_PROGRESS=3 }
class ExerciseInfo(val exerciseTrackedStatus:Int)
class TypeCaps { val supportedDataTypes=setOf(DataType.HEART_RATE_BPM) }
class Capabilities { val supportedExerciseTypes=setOf(ExerciseType.WORKOUT); @Suppress("UNUSED_PARAMETER") fun getExerciseTypeCapabilities(type:ExerciseType)=TypeCaps() }
class ExerciseConfig(val exerciseType:ExerciseType,val dataTypes:Set<DataType<Double,Sample>>,val isAutoPauseAndResumeEnabled:Boolean,val isGpsEnabled:Boolean)
