package cl.iberfit.nativebridge.heartrate

class IBERFITHeartRateSessionManager(
    providers: List<IBERFITHeartRateProvider>
) : IBERFITHeartRateProviderListener {
    private val providersById =
        providers.associateBy { it.descriptor.providerId }

    private var sessionContext: IBERFITHeartRateSessionContext? = null
    private var sessionListener: IBERFITHeartRateSessionListener? = null
    private var preferredProviderId: String? = null
    private var primaryProviderId: String? = null
    private val failedProviders = mutableSetOf<String>()

    init {
        require(providersById.size == providers.size) {
            "Heart-rate providerId values must be unique"
        }

        providers.forEach { it.setListener(this) }
    }

    fun start(
        context: IBERFITHeartRateSessionContext,
        listener: IBERFITHeartRateSessionListener,
        preferredProviderId: String? = null
    ): Boolean {
        val activeContext = sessionContext
        val activeProviderId = primaryProviderId

        if (activeProviderId != null && activeContext != null) {
            if (activeContext.executionId == context.executionId) {
                sessionListener = listener
                this.preferredProviderId = preferredProviderId
                return true
            }

            return false
        }

        val selected = IBERFITHeartRateProviderSelector.select(
            snapshots = snapshots(),
            preferredProviderId = preferredProviderId
        ) ?: return false

        failedProviders.clear()
        sessionContext = context
        sessionListener = listener
        this.preferredProviderId = preferredProviderId

        activateProvider(
            selected.descriptor.providerId,
            if (
                preferredProviderId != null &&
                selected.descriptor.providerId == preferredProviderId
            ) {
                IBERFITHeartRateProviderChangeReason.USER_PREFERENCE
            } else {
                IBERFITHeartRateProviderChangeReason.INITIAL_SELECTION
            }
        )
        return sessionContext == context && primaryProviderId != null
    }

    fun pause() {
        primaryProvider()?.pause()
    }

    fun resume() {
        primaryProvider()?.resume()
    }

    fun stop() {
        val previous = primaryProvider()
        // Detach first: stop may synchronously report ERROR/DISCONNECTED.
        primaryProviderId = null
        sessionContext = null
        sessionListener = null
        preferredProviderId = null
        failedProviders.clear()
        previous?.stop()
    }

    fun currentPrimaryProviderId(): String? = primaryProviderId

    fun currentExecutionId(): String? = sessionContext?.executionId

    fun snapshots(): List<IBERFITHeartRateProviderSnapshot> =
        providersById.values.map { it.snapshot() }

    override fun onProviderStateChanged(
        snapshot: IBERFITHeartRateProviderSnapshot
    ) {
        if (snapshot.descriptor.providerId != primaryProviderId) return
        sessionListener?.onProviderStateChanged(snapshot)

        if (snapshot.descriptor.providerId != primaryProviderId) return
        if (snapshot.isUsablePrimary()) return

        val reason =
            if (
                snapshot.state ==
                    IBERFITHeartRateProviderState.DISCONNECTED
            ) {
                IBERFITHeartRateProviderChangeReason.SOURCE_DISCONNECTED
            } else {
                IBERFITHeartRateProviderChangeReason.SOURCE_UNAVAILABLE
            }

        failOverFrom(snapshot.descriptor.providerId, reason)
    }

    override fun onHeartRateSample(sample: IBERFITHeartRateSample) {
        val context = sessionContext ?: return
        if (sample.providerId != primaryProviderId) return

        val sampleExecutionId = sample.executionId
        if (
            sampleExecutionId != null &&
            sampleExecutionId != context.executionId
        ) {
            return
        }

        val sampleSessionId = sample.sessionId
        if (
            sampleSessionId != null &&
            sampleSessionId != context.sessionId
        ) {
            return
        }

        val canonical = sample.copy(
            quality = if (sample.isPhysiologicallyPlausible) {
                sample.quality
            } else {
                IBERFITHeartRateQuality.OUT_OF_RANGE
            },
            executionId = sample.executionId ?: context.executionId,
            sessionId = sample.sessionId ?: context.sessionId
        )

        sessionListener?.onHeartRateSample(canonical)
    }

    override fun onProviderError(error: IBERFITHeartRateProviderError) {
        if (error.providerId != primaryProviderId) return
        sessionListener?.onProviderError(error)

        if (error.providerId == primaryProviderId && error.recoverable) {
            failOverFrom(
                error.providerId,
                IBERFITHeartRateProviderChangeReason.SOURCE_UNAVAILABLE
            )
        }
    }

    private fun chooseProvider(
        excludedProviderIds: Set<String> = emptySet()
    ): IBERFITHeartRateProviderSnapshot? =
        IBERFITHeartRateProviderSelector.select(
            snapshots = snapshots(),
            preferredProviderId = preferredProviderId,
            excludedProviderIds = excludedProviderIds
        )

    private fun activateProvider(
        providerId: String,
        reason: IBERFITHeartRateProviderChangeReason
    ) {
        val context = sessionContext ?: return
        val next = providersById[providerId] ?: return
        val previous = primaryProviderId

        if (previous == providerId) {
            next.start(context)
            return
        }

        // Fence synchronous callbacks from the old provider before stopping it.
        primaryProviderId = providerId
        previous?.let { providersById[it] }?.stop()
        if (primaryProviderId != providerId || sessionContext != context) return

        sessionListener?.onPrimaryProviderChanged(
            IBERFITHeartRateProviderChange(
                previousProviderId = previous,
                nextProviderId = providerId,
                reason = reason
            )
        )

        if (primaryProviderId == providerId && sessionContext == context) next.start(context)
    }

    private fun failOverFrom(
        providerId: String,
        reason: IBERFITHeartRateProviderChangeReason
    ) {
        if (providerId != primaryProviderId || sessionContext == null) return
        // A failing provider may look selectable again after stop() resets it.
        // Never bounce between failed sources within the same execution.
        failedProviders.add(providerId)
        val next = chooseProvider(
            excludedProviderIds = failedProviders.toSet()
        )

        if (next == null) {
            val previous = primaryProviderId
            val listener = sessionListener
            primaryProviderId = null
            sessionContext = null
            sessionListener = null
            preferredProviderId = null
            previous?.let { providersById[it] }?.stop()

            listener?.onPrimaryProviderChanged(
                IBERFITHeartRateProviderChange(
                    previousProviderId = previous,
                    nextProviderId = null,
                    reason = reason
                )
            )
            return
        }

        activateProvider(next.descriptor.providerId, reason)
    }

    private fun primaryProvider(): IBERFITHeartRateProvider? =
        primaryProviderId?.let { providersById[it] }

    private fun IBERFITHeartRateProviderSnapshot.isUsablePrimary(): Boolean =
        available &&
            capabilities.supportsLiveHeartRate &&
            state != IBERFITHeartRateProviderState.UNSUPPORTED &&
            state != IBERFITHeartRateProviderState.ERROR &&
            state != IBERFITHeartRateProviderState.DISCONNECTED
}