package cl.iberfit.nativebridge.wear

import android.content.Context
import android.util.Log
import android.os.SystemClock
import androidx.health.services.client.ExerciseUpdateCallback
import androidx.health.services.client.HealthServices
import androidx.health.services.client.data.Availability
import androidx.health.services.client.data.DataType
import androidx.health.services.client.data.ExerciseConfig
import androidx.health.services.client.data.ExerciseLapSummary
import androidx.health.services.client.data.ExerciseType
import androidx.health.services.client.data.ExerciseState
import androidx.health.services.client.data.ExerciseUpdate
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateContactStatus
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateDeviceType
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProvider
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderCapabilities
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderDescriptor
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderError
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderListener
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderSnapshot
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateProviderState
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateQuality
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateSample
import cl.iberfit.nativebridge.heartrate.IBERFITHeartRateSessionContext

// Public ExerciseInfo.exerciseTrackedStatus and ExerciseStateInfo.endReason
// return Int values, but rc02 marks their constants as library-only.
// Keep the pinned SDK wire mapping in one place, checked against the actual
// dependency by IBERFITWearExerciseIdleTest. Unknown/null values fail closed.
// https://issuetracker.google.com/issues/397326570
// AndroidX source: ExerciseTrackedStatus.kt and ExerciseEndReason.kt.
private object WearHealthServicesWireValues {
    const val OTHER_APP = 1
    const val OWNED = 2
    const val IDLE = 3
    const val USER_END = 4
}

// Only global idle permits a fresh start; foreign activity must not be superseded.
internal fun isWearExerciseDefinitelyIdle(status: Int?): Boolean =
    status == WearHealthServicesWireValues.IDLE

// A positive ownership result is required before asking Health Services to end.
internal fun isWearExerciseDefinitelyOwned(status: Int?): Boolean =
    status == WearHealthServicesWireValues.OWNED

// For cleanup/lease reconciliation only, not authorization to start.
internal fun isWearExerciseDefinitelyNotOwned(status: Int?): Boolean =
    isWearExerciseDefinitelyIdle(status) || status == WearHealthServicesWireValues.OTHER_APP

internal fun isWearExerciseUserEnded(reason: Int?): Boolean =
    reason == WearHealthServicesWireValues.USER_END

class IBERFITWearHealthServicesBridge(
    context: Context
) : IBERFITHeartRateProvider {
    private val appContext = context.applicationContext
    private val mainExecutor = appContext.mainExecutor

    val exerciseClient =
        HealthServices.getClient(appContext).exerciseClient

    val requestedDataTypes = setOf(DataType.HEART_RATE_BPM)

    override val descriptor = IBERFITHeartRateProviderDescriptor(
        providerId = PROVIDER_ID,
        displayName = "Wear OS Health Services",
        transportFamily = "wear_os",
        priority = 100
    )

    private val providerCapabilities =
        IBERFITHeartRateProviderCapabilities(
            supportsLiveHeartRate = true,
            supportsContactStatus = false,
            supportsRrIntervals = false,
            supportsPauseResume = true,
            supportsBackgroundStreaming = false
        )

    private var listener: IBERFITHeartRateProviderListener? = null
    private var providerState = IBERFITHeartRateProviderState.IDLE
    private var sessionContext: IBERFITHeartRateSessionContext? = null
    private var callbackRegistered = false
    private var callbackRequested = false
    private var pendingStart = false
    private var exerciseStarted = false
    private var closed = false
    private var startGeneration = 0L
    private val captureOwner = Any()
    private val liveSamples = IBERFITWearLiveSampleFence()
    private var startInFlight = false
    private var endInFlight = false
    private var endUnconfirmed = false
    private var awaitingReconcile = false
    private var wantsActive = false
    private var transitionGeneration = 0L

    private val exerciseCallback = object : ExerciseUpdateCallback {
        override fun onRegistered() {
            if (closed || !captureLease.owns(captureOwner)) return
            callbackRegistered = true

            Log.i(
                TAG,
                "CALLBACK_REGISTERED"
            )

            emitSnapshot()
            if (pendingStart) reconcileThenBeginExercise()
        }

        override fun onRegistrationFailed(throwable: Throwable) {
            if (closed || !captureLease.owns(captureOwner)) return
            callbackRequested = false
            callbackRegistered = false
            pendingStart = false
            if (!startInFlight && !exerciseStarted && !endInFlight) captureLease.release(captureOwner)

            Log.e(
                TAG,
                "CALLBACK_REGISTRATION_FAILED rootCause=${rootCauseName(throwable)}",
                throwable
            )

            setState(IBERFITHeartRateProviderState.ERROR)
            emitError(
                code = "CALLBACK_REGISTRATION_FAILED",
                throwable = throwable,
                recoverable = true
            )
        }

        override fun onExerciseUpdateReceived(update: ExerciseUpdate) {
            val state = update.exerciseStateInfo.state

            Log.d(
                TAG,
                "EXERCISE_UPDATE state=$state"
            )

            if (closed || !captureLease.owns(captureOwner)) return
            if (state.isEnded) {
                // Do not interpret an old ENDED while checking or starting a fresh session.
                if (exerciseStarted && !pendingStart && !endInFlight && !endUnconfirmed) {
                    exerciseStarted = false
                    wantsActive = false
                    liveSamples.suspendCapture()
                    sessionContext = null
                    captureLease.release(captureOwner)
                    setState(IBERFITHeartRateProviderState.DISCONNECTED)
                }
                return
            }
            val context = sessionContext ?: return
            if (!exerciseStarted || pendingStart) return
            if (!wantsActive || state != ExerciseState.ACTIVE) {
                liveSamples.suspendCapture()
                if (!wantsActive && state == ExerciseState.USER_PAUSED && providerState != IBERFITHeartRateProviderState.PAUSED) {
                    setState(IBERFITHeartRateProviderState.PAUSED)
                }
                return
            }
            liveSamples.confirmActive(SystemClock.elapsedRealtime())
            if (providerState != IBERFITHeartRateProviderState.ACTIVE) {
                Log.i(TAG, "EXERCISE_ACTIVE_CONFIRMED")
                setState(IBERFITHeartRateProviderState.ACTIVE)
            }
            val heartRatePoints =
                update.latestMetrics.getData(DataType.HEART_RATE_BPM)

            Log.d(
                TAG,
                "HEART_RATE_POINTS count=${heartRatePoints.size}"
            )

            heartRatePoints.sortedBy { it.timeDurationFromBoot }.forEach { point ->
                val receivedAt = System.currentTimeMillis()
                val recordedAt = liveSamples.recordedAt(
                    point.timeDurationFromBoot.toMillis(), SystemClock.elapsedRealtime(), receivedAt
                ) ?: return@forEach
                val bpm = point.value
                val quality =
                    if (
                        bpm in
                            IBERFITHeartRateSample.MIN_PLAUSIBLE_BPM..
                                IBERFITHeartRateSample.MAX_PLAUSIBLE_BPM
                    ) {
                        IBERFITHeartRateQuality.VALID
                    } else {
                        IBERFITHeartRateQuality.OUT_OF_RANGE
                    }

                listener?.onHeartRateSample(
                    IBERFITHeartRateSample(
                        bpm = bpm,
                        recordedAtEpochMs = recordedAt,
                        receivedAtEpochMs = receivedAt,
                        providerId = descriptor.providerId,
                        deviceId = null,
                        deviceType = IBERFITHeartRateDeviceType.WATCH,
                        quality = quality,
                        contactStatus =
                            IBERFITHeartRateContactStatus.UNKNOWN,
                        executionId = context.executionId,
                        sessionId = context.sessionId
                    )
                )
            }
        }

        override fun onLapSummaryReceived(
            lapSummary: ExerciseLapSummary
        ) {
            // IBERFIT heart-rate sessions do not depend on lap summaries.
        }

        override fun onAvailabilityChanged(
            dataType: androidx.health.services.client.data.DataType<*, *>,
            availability: Availability
        ) {
            if (dataType == DataType.HEART_RATE_BPM) {
                Log.i(
                    TAG,
                    "HEART_RATE_AVAILABILITY class=${availability.javaClass.simpleName} id=${availability.id} value=$availability"
                )

                emitSnapshot()
            }
        }
    }

    override fun snapshot(): IBERFITHeartRateProviderSnapshot =
        IBERFITHeartRateProviderSnapshot(
            descriptor = descriptor,
            capabilities = providerCapabilities,
            state = providerState,
            available =
                !closed &&
                    providerState !=
                        IBERFITHeartRateProviderState.UNSUPPORTED &&
                    providerState != IBERFITHeartRateProviderState.ERROR,
            connected = exerciseStarted,
            lastUpdatedAtEpochMs = System.currentTimeMillis()
        )

    override fun setListener(
        listener: IBERFITHeartRateProviderListener?
    ) {
        this.listener = listener
        listener?.onProviderStateChanged(snapshot())
    }

    override fun start(context: IBERFITHeartRateSessionContext) {
        if (closed) {
            emitError(
                code = "PROVIDER_CLOSED",
                message = "Wear Health Services provider is closed.",
                recoverable = false
            )
            return
        }

        val existingContext = sessionContext
        if (
            (exerciseStarted || pendingStart) &&
            existingContext?.executionId == context.executionId
        ) {
            emitSnapshot()
            return
        }

        if (
            exerciseStarted &&
            existingContext?.executionId != context.executionId
        ) {
            emitError(
                code = "SESSION_ALREADY_ACTIVE",
                message =
                    "A different IBERFIT heart-rate session is already active.",
                recoverable = true
            )
            return
        }

        if (!captureLease.acquire(captureOwner)) {
            emitError(code = "EXERCISE_RECOVERY_REQUIRED", recoverable = true)
            return
        }
        sessionContext = context
        wantsActive = true
        liveSamples.suspendCapture()
        pendingStart = true
        awaitingReconcile = false
        startGeneration += 1L
        setState(IBERFITHeartRateProviderState.CONNECTING)

        if (callbackRegistered) {
            reconcileThenBeginExercise()
        } else if (!callbackRequested) {
            callbackRequested = true
            try {
                exerciseClient.setUpdateCallback(exerciseCallback)
            } catch (throwable: Throwable) {
                callbackRequested = false
                pendingStart = false
                captureLease.release(captureOwner)
                setState(IBERFITHeartRateProviderState.ERROR)
                emitError(code = "CALLBACK_REGISTRATION_FAILED", throwable = throwable, recoverable = true)
            }
        }
    }

    override fun pause() {
        wantsActive = false
        liveSamples.suspendCapture()
        if (!exerciseStarted || !captureLease.owns(captureOwner)) {
            // If start is still pending, cancel rather than letting capture begin after pause.
            stop()
            emitError(code = "PAUSE_WITHOUT_ACTIVE_EXERCISE", recoverable = true)
            return
        }
        val generation = ++transitionGeneration
        val future = exerciseClient.pauseExerciseAsync()
        future.addListener({
            if (closed || generation != transitionGeneration || !exerciseStarted) return@addListener
            try {
                future.get()
                // USER_PAUSED is confirmed only in onExerciseUpdateReceived.
            } catch (throwable: Throwable) {
                setState(IBERFITHeartRateProviderState.ERROR)
                emitError(code = "PAUSE_FAILED", throwable = throwable, recoverable = true)
            }
        }, mainExecutor)
    }

    override fun resume() {
        if (!exerciseStarted || !captureLease.owns(captureOwner)) {
            emitError(code = "RESUME_WITHOUT_ACTIVE_EXERCISE", recoverable = true)
            return
        }
        liveSamples.suspendCapture()
        // Do not forward flushed samples while the resume call is pending.
        wantsActive = false
        val generation = ++transitionGeneration
        val future = exerciseClient.resumeExerciseAsync()
        future.addListener({
            if (closed || generation != transitionGeneration || !exerciseStarted) return@addListener
            try {
                future.get()
                wantsActive = true
                setState(IBERFITHeartRateProviderState.ACQUIRING)
                // ACTIVE is set only by an actual ExerciseUpdate.
            } catch (throwable: Throwable) {
                setState(IBERFITHeartRateProviderState.ERROR)
                emitError(code = "RESUME_FAILED", throwable = throwable, recoverable = true)
            }
        }, mainExecutor)
    }

    override fun stop() {
        pendingStart = false
        startGeneration += 1L
        transitionGeneration += 1L
        wantsActive = false
        liveSamples.suspendCapture()
        sessionContext = null
        if (!captureLease.owns(captureOwner)) return
        // A possibly successful late start still holds the process lease. Its
        // callback, not this path, will request end if needed.
        if (startInFlight || endInFlight || endUnconfirmed) return
        if (exerciseStarted) endOwnedExercise()
        else {
            captureLease.release(captureOwner)
            if (!closed) setState(IBERFITHeartRateProviderState.IDLE)
        }
    }

    private fun endOwnedExercise() {
        if (!captureLease.owns(captureOwner) || !exerciseStarted || endInFlight || endUnconfirmed) return
        endInFlight = true
        val endFuture = runCatching { exerciseClient.endExerciseAsync() }.getOrElse {
            endInFlight = false
            endUnconfirmed = true
            // Keep lease and ownership. A failed end is not confirmation.
            if (!closed) setState(IBERFITHeartRateProviderState.ERROR)
            return
        }
        endFuture.addListener({
            endInFlight = false
            try {
                endFuture.get()
                exerciseStarted = false
                captureLease.release(captureOwner)
                if (!closed) setState(IBERFITHeartRateProviderState.IDLE)
            } catch (throwable: Throwable) {
                endUnconfirmed = true
                // Retain lease; no automatic takeover of an unresolved exercise.
                if (!closed) {
                    setState(IBERFITHeartRateProviderState.ERROR)
                    emitError(code = "END_UNCONFIRMED", throwable = throwable, recoverable = true)
                }
            }
        }, mainExecutor)
    }

    fun close() {
        if (closed) return
        closed = true
        listener = null
        stop()
        if (callbackRequested) exerciseClient.clearUpdateCallbackAsync(exerciseCallback)
    }

    private fun reconcileThenBeginExercise() {
        val context = sessionContext ?: return
        if (!pendingStart || !callbackRegistered || exerciseStarted || awaitingReconcile) return
        awaitingReconcile = true

        val generation = startGeneration
        setState(IBERFITHeartRateProviderState.ACQUIRING)

        val currentInfoFuture =
            exerciseClient.getCurrentExerciseInfoAsync()

        currentInfoFuture.addListener({
            try {
                val info = currentInfoFuture.get()

                if (!isCurrentStart(generation, context)) {
                    return@addListener
                }

                if (isWearExerciseDefinitelyIdle(info.exerciseTrackedStatus)) {
                    beginFreshExercise(generation, context)
                    return@addListener
                }
                // Do not end an exercise merely because the type is known: it
                // can belong to another app or to a previous unresolved session.
                pendingStart = false
                captureLease.release(captureOwner)
                setState(IBERFITHeartRateProviderState.ERROR)
                emitError(code = "EXERCISE_ALREADY_IN_PROGRESS", recoverable = true)
            } catch (throwable: Throwable) {
                if (!isCurrentStart(generation, context)) {
                    return@addListener
                }

                pendingStart = false
                captureLease.release(captureOwner)
                setState(IBERFITHeartRateProviderState.ERROR)
                emitError(
                    code = "CURRENT_EXERCISE_INFO_FAILED",
                    throwable = throwable,
                    recoverable = true
                )
            }
        }, mainExecutor)
    }

    private fun beginFreshExercise(
        generation: Long,
        context: IBERFITHeartRateSessionContext
    ) {
        if (!isCurrentStart(generation, context)) return

        val capabilitiesFuture =
            exerciseClient.getCapabilitiesAsync()

        capabilitiesFuture.addListener({
            try {
                val capabilities = capabilitiesFuture.get()

                if (!isCurrentStart(generation, context)) {
                    return@addListener
                }

                if (
                    ExerciseType.WORKOUT !in
                        capabilities.supportedExerciseTypes
                ) {
                    pendingStart = false
                    captureLease.release(captureOwner)
                    setState(
                        IBERFITHeartRateProviderState.UNSUPPORTED
                    )
                    emitError(
                        code = "WORKOUT_UNSUPPORTED",
                        message =
                            "Health Services does not support WORKOUT.",
                        recoverable = false
                    )
                    return@addListener
                }

                val workoutCapabilities =
                    capabilities.getExerciseTypeCapabilities(
                        ExerciseType.WORKOUT
                    )

                if (
                    DataType.HEART_RATE_BPM !in
                        workoutCapabilities.supportedDataTypes
                ) {
                    pendingStart = false
                    captureLease.release(captureOwner)
                    setState(
                        IBERFITHeartRateProviderState.UNSUPPORTED
                    )
                    emitError(
                        code = "HEART_RATE_UNSUPPORTED",
                        message =
                            "Health Services does not support HEART_RATE_BPM.",
                        recoverable = false
                    )
                    return@addListener
                }

                val config = ExerciseConfig(
                    exerciseType = ExerciseType.WORKOUT,
                    dataTypes = requestedDataTypes,
                    isAutoPauseAndResumeEnabled = false,
                    isGpsEnabled = false
                )

                // Recheck immediately before the potentially superseding operation.
                val recheck = exerciseClient.getCurrentExerciseInfoAsync()
                recheck.addListener(recheckListener@{
                    if (!isCurrentStart(generation, context)) return@recheckListener
                    try {
                        if (!isWearExerciseDefinitelyIdle(recheck.get().exerciseTrackedStatus)) {
                            pendingStart = false
                            captureLease.release(captureOwner)
                            setState(IBERFITHeartRateProviderState.ERROR)
                            emitError(code = "EXERCISE_ALREADY_IN_PROGRESS", recoverable = true)
                            return@recheckListener
                        }
                        val startFuture = exerciseClient.startExerciseAsync(config)
                        startInFlight = true
                        startFuture.addListener(startListener@{
                            startInFlight = false
                            try {
                                startFuture.get()
                                exerciseStarted = true
                                if (!isCurrentStart(generation, context)) {
                                    endOwnedExercise()
                                    return@startListener
                                }
                                pendingStart = false
                                Log.i(TAG, "EXERCISE_START_REQUEST_SUCCEEDED")
                                // Await real ACTIVE update, not just future success.
                                setState(IBERFITHeartRateProviderState.ACQUIRING)
                            } catch (throwable: Throwable) {
                                exerciseStarted = false
                                captureLease.release(captureOwner)
                                if (!isCurrentStart(generation, context)) return@startListener
                                pendingStart = false
                                setState(IBERFITHeartRateProviderState.ERROR)
                                emitError(code = "START_FAILED", throwable = throwable, recoverable = true)
                            }
                        }, mainExecutor)
                    } catch (throwable: Throwable) {
                        if (!isCurrentStart(generation, context)) return@recheckListener
                        pendingStart = false
                        if (!startInFlight) captureLease.release(captureOwner)
                        setState(IBERFITHeartRateProviderState.ERROR)
                        emitError(code = "START_PREFLIGHT_FAILED", throwable = throwable, recoverable = true)
                    }
                }, mainExecutor)
            } catch (throwable: Throwable) {
                if (!isCurrentStart(generation, context)) return@addListener
                pendingStart = false
                captureLease.release(captureOwner)
                setState(IBERFITHeartRateProviderState.ERROR)
                emitError(
                    code = "CAPABILITIES_FAILED",
                    throwable = throwable,
                    recoverable = true
                )
            }
        }, mainExecutor)
    }

    private fun isCurrentStart(
        generation: Long,
        context: IBERFITHeartRateSessionContext
    ): Boolean =
        !closed &&
            captureLease.owns(captureOwner) &&
            pendingStart &&
            generation == startGeneration &&
            sessionContext == context

    private fun setState(state: IBERFITHeartRateProviderState) {
        providerState = state
        emitSnapshot()
    }

    private fun emitSnapshot() {
        listener?.onProviderStateChanged(snapshot())
    }

    private fun emitError(
        code: String,
        message: String? = null,
        throwable: Throwable? = null,
        recoverable: Boolean
    ) {
        listener?.onProviderError(
            IBERFITHeartRateProviderError(
                providerId = descriptor.providerId,
                code = code,
                message =
                    message ?:
                        throwable?.let { rootCauseName(it) },
                recoverable = recoverable
            )
        )
    }

    private fun rootCauseName(throwable: Throwable): String {
        var current = throwable
        while (current.cause != null && current.cause !== current) {
            current = current.cause!!
        }
        return current.javaClass.simpleName
    }

    companion object {
        internal val captureLease = IBERFITWearCaptureLease()
        internal fun sharedCaptureLease(): IBERFITWearCaptureLease = captureLease
        private const val TAG =
            "IBERFITHealthServices"

        const val PROVIDER_ID = "wear_os_health_services"
    }
}