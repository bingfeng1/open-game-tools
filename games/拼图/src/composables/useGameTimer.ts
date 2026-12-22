import { ref } from 'vue'

/**
 * 计时器只在第一次实际拖动后启动，切到后台时暂停。
 * 每 5 秒触发一次自动保存回调。
 */
export function useGameTimer() {
    const elapsedMs = ref(0)
    const started = ref(false)
    const running = ref(false)
    let accumulatedMs = 0
    let segmentStart = 0
    let tickHandle: number | undefined
    let lastSaveBucket = -1
    let onSaveTick: (() => void) | undefined

    function getElapsed(): number {
        return accumulatedMs + (running.value ? performance.now() - segmentStart : 0)
    }

    function syncElapsed(): void {
        elapsedMs.value = Math.max(0, Math.floor(getElapsed()))
    }

    function tickClock(): void {
        if (!running.value) {
            return
        }
        syncElapsed()
        const bucket = Math.floor(getElapsed() / 5000)
        if (bucket !== lastSaveBucket) {
            lastSaveBucket = bucket
            onSaveTick?.()
        }
    }

    function startClock(): void {
        if (running.value || document.hidden) {
            return
        }
        running.value = true
        segmentStart = performance.now()
        syncElapsed()
        if (tickHandle === undefined) {
            tickHandle = window.setInterval(tickClock, 250)
        }
    }

    function stopClock(): void {
        if (running.value) {
            accumulatedMs += performance.now() - segmentStart
            running.value = false
        }
        if (tickHandle !== undefined) {
            window.clearInterval(tickHandle)
            tickHandle = undefined
        }
        elapsedMs.value = Math.max(0, Math.floor(accumulatedMs))
    }

    function beginFirstDrag(): void {
        if (started.value) {
            return
        }
        started.value = true
        startClock()
    }

    function load(elapsed: number, wasStarted: boolean): void {
        stopClock()
        accumulatedMs = Math.max(0, elapsed)
        started.value = wasStarted
        lastSaveBucket = Math.floor(accumulatedMs / 5000)
        elapsedMs.value = Math.floor(accumulatedMs)
        if (wasStarted) {
            startClock()
        }
    }

    function reset(): void {
        stopClock()
        started.value = false
        accumulatedMs = 0
        segmentStart = 0
        lastSaveBucket = -1
        elapsedMs.value = 0
    }

    function pause(): void {
        stopClock()
    }

    function resume(): void {
        if (started.value) {
            startClock()
        }
    }

    function setSaveTickHandler(handler: () => void): void {
        onSaveTick = handler
    }

    function dispose(): void {
        stopClock()
        onSaveTick = undefined
    }

    return {
        elapsedMs,
        started,
        running,
        getElapsed,
        startClock,
        stopClock,
        beginFirstDrag,
        load,
        reset,
        pause,
        resume,
        setSaveTickHandler,
        dispose,
    }
}
