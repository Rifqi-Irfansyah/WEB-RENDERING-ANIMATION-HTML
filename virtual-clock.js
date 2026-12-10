/* Deterministic clock shim. Makes rAF, timers, CSS animations, performance.now()
   and Date.now() follow the export timeline instead of wall-clock screenshot time. */
(() => {
    const realRAF = window.requestAnimationFrame.bind(window);
    const realCancelRAF = window.cancelAnimationFrame.bind(window);
    const realSetTimeout = window.setTimeout.bind(window);
    const realSetInterval = window.setInterval.bind(window);
    const realClearTimeout = window.clearTimeout.bind(window);
    const realClearInterval = window.clearInterval.bind(window);
    const realNow = performance.now.bind(performance);
    const realDateNow = Date.now.bind(Date);

    const state = {
        enabled: false,
        now: 0,
        basePerf: 0,
        baseDate: 0,
        seq: 1000000,
        raf: new Map(),
        timers: new Map(),
        realRafs: new Map(),
        realTimers: new Map(),
        suppressedRafs: [],
        suppressedTimers: []
    };

    const nextId = () => state.seq++;
    const perfNow = () => state.basePerf + state.now;

    function schedule(fn, delay, args, interval) {
        const id = nextId();
        state.timers.set(id, {
            id,
            fn,
            args,
            interval,
            due: state.now + Math.max(0, Number(delay) || 0)
        });
        return id;
    }

    window.requestAnimationFrame = function (callback) {
        if (state.enabled) {
            const id = nextId();
            state.raf.set(id, callback);
            return id;
        }
        const realId = realRAF(timestamp => {
            state.realRafs.delete(realId);
            if (state.enabled) {
                state.suppressedRafs.push(callback);
                return;
            }
            callback(timestamp);
        });
        state.realRafs.set(realId, callback);
        return realId;
    };

    window.cancelAnimationFrame = function (id) {
        if (state.raf.delete(id)) return;
        if (state.realRafs.has(id)) {
            realCancelRAF(id);
            state.realRafs.delete(id);
        }
    };

    window.setTimeout = function (fn, delay, ...args) {
        if (state.enabled) return schedule(fn, delay, args, null);
        const realId = realSetTimeout(() => {
            state.realTimers.delete(realId);
            if (state.enabled) {
                state.suppressedTimers.push({ fn, args, delay, interval: null });
                return;
            }
            fn(...args);
        }, delay);
        state.realTimers.set(realId, { fn, args, delay, interval: null });
        return realId;
    };

    window.setInterval = function (fn, delay, ...args) {
        if (state.enabled) return schedule(fn, delay, args, delay);
        const realId = realSetInterval(() => {
            if (state.enabled) return;
            fn(...args);
        }, delay);
        state.realTimers.set(realId, { fn, args, delay, interval: delay });
        return realId;
    };

    const clearAny = id => {
        if (state.timers.delete(id)) return;
        if (state.realTimers.has(id)) {
            realClearTimeout(id);
            realClearInterval(id);
            state.realTimers.delete(id);
        }
    };
    window.clearTimeout = clearAny;
    window.clearInterval = clearAny;

    Object.defineProperty(performance, 'now', {
        configurable: true,
        value: () => (state.enabled ? perfNow() : realNow())
    });
    Date.now = () => (state.enabled ? state.baseDate + state.now : realDateNow());

    window.__vc = {
        get enabled() { return state.enabled; },
        realRAF,
        realSetTimeout,
        realNow,
        enable() {
            if (state.enabled) return;
            state.basePerf = realNow();
            state.baseDate = realDateNow();

            /* Keep callbacks that were scheduled before virtual time started. */
            for (const callback of state.realRafs.values()) {
                state.raf.set(nextId(), callback);
            }
            for (const id of state.realRafs.keys()) realCancelRAF(id);
            state.realRafs.clear();

            for (const item of state.realTimers.values()) schedule(item.fn, item.delay, item.args, item.interval);
            for (const id of state.realTimers.keys()) {
                realClearTimeout(id);
                realClearInterval(id);
            }
            state.realTimers.clear();

            state.now = 0;
            state.enabled = true;

            for (const callback of state.suppressedRafs) state.raf.set(nextId(), callback);
            state.suppressedRafs.length = 0;
            for (const item of state.suppressedTimers) schedule(item.fn, item.delay, item.args, item.interval);
            state.suppressedTimers.length = 0;
        },
        tick(timeMs) {
            if (!state.enabled) return;
            const target = Math.max(0, Number(timeMs) || 0);
            state.now = target;

            let guard = 0;
            while (guard++ < 2000) {
                let next = null;
                for (const timer of state.timers.values()) {
                    if (timer.due <= target && (!next || timer.due < next.due)) next = timer;
                }
                if (!next) break;
                state.now = next.due;
                try { next.fn(...next.args); }
                catch (error) { window.__vcError = String(error && error.message ? error.message : error); }
                if (next.interval != null) next.due = state.now + Math.max(1, Number(next.interval) || 1);
                else state.timers.delete(next.id);
            }
            state.now = target;

            try {
                document.getAnimations().forEach(animation => {
                    animation.pause();
                    const timing = animation.effect && animation.effect.getComputedTiming
                        ? animation.effect.getComputedTiming()
                        : null;
                    const duration = timing && Number.isFinite(timing.duration) ? timing.duration : 0;
                    animation.currentTime = duration > 0 ? target % duration : target;
                });
            } catch (error) {
                window.__vcError = String(error && error.message ? error.message : error);
            }

            const due = [...state.raf.entries()];
            state.raf.clear();
            for (const [, callback] of due) {
                try { callback(perfNow()); }
                catch (error) { window.__vcError = String(error && error.message ? error.message : error); }
            }
        }
    };
})();
