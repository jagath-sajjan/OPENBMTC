import type { RoutinePlace } from './storage';

export interface IstParts {
    hour: number;
    minute: number;
    totalMinutes: number;
}

export function getIstParts(date: Date = new Date()): IstParts {
    const istOffsetMs = 5.5 * 60 * 60 * 1000;
    const ist = new Date(date.getTime() + istOffsetMs);
    const hour = ist.getUTCHours();
    const minute = ist.getUTCMinutes();
    return { hour, minute, totalMinutes: hour * 60 + minute };
}

export function formatMinutesAsClock(totalMinutes: number): string {
    const wrapped = ((Math.round(totalMinutes) % 1440) + 1440) % 1440;
    const h = Math.floor(wrapped / 60);
    const m = wrapped % 60;
    return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseHHMM(raw: string): number | null {
    const m = raw.trim().match(/^(\d{1,2}):(\d{2})$/);
    if (!m) return null;
    const h = Number.parseInt(m[1], 10);
    const min = Number.parseInt(m[2], 10);
    if (!Number.isFinite(h) || !Number.isFinite(min) || h < 0 || h > 23 || min < 0 || min > 59) {
        return null;
    }
    return h * 60 + min;
}

export function parseTimeList(raw: string): string[] {
    const parts = raw
        .split(/[\s,;]+/)
        .map((p) => p.trim())
        .filter(Boolean);
    const seen = new Set<number>();
    const valid: number[] = [];
    for (const part of parts) {
        const mins = parseHHMM(part);
        if (mins !== null && !seen.has(mins)) {
            seen.add(mins);
            valid.push(mins);
        }
    }
    valid.sort((a, b) => a - b);
    return valid.map(formatMinutesAsClock);
}

export function findNextScheduled(
    times: string[],
    nowMinutes: number
): { time: string; minutesAway: number; tomorrow: boolean } | null {
    if (!times || times.length === 0) return null;
    const parsed = times
        .map((t) => ({ raw: t, mins: parseHHMM(t) }))
        .filter((x): x is { raw: string; mins: number } => x.mins !== null)
        .sort((a, b) => a.mins - b.mins);

    if (parsed.length === 0) return null;

    for (const entry of parsed) {
        if (entry.mins >= nowMinutes - 1) {
            return {
                time: formatMinutesAsClock(entry.mins),
                minutesAway: Math.max(0, entry.mins - nowMinutes),
                tomorrow: false,
            };
        }
    }

    const first = parsed[0];
    return {
        time: formatMinutesAsClock(first.mins),
        minutesAway: 1440 - nowMinutes + first.mins,
        tomorrow: true,
    };
}

export interface LastBusWindow {
    time: string;
    minutesAway: number;
    departedRecently: boolean;
}

/**
 * Returns a gentle last-bus window when current IST time is within 90 min before
 * (or 10 min after) the user's configured lastBusTime. Handles post-midnight times cleanly.
 */
export function getLastBusWindow(
    lastBusTime: string | undefined,
    nowMinutes: number
): LastBusWindow | null {
    if (!lastBusTime) return null;
    const target = parseHHMM(lastBusTime);
    if (target === null) return null;

    // Signed shortest cyclic difference in [-720, +720)
    let diff = target - nowMinutes;
    while (diff > 720) diff -= 1440;
    while (diff <= -720) diff += 1440;

    if (diff <= 90 && diff >= -10) {
        return {
            time: formatMinutesAsClock(target),
            minutesAway: diff,
            departedRecently: diff < 0,
        };
    }
    return null;
}

export function estimateWalkMinutes(distanceMeters: number): number {
    return Math.max(1, Math.round(distanceMeters / 80));
}

export function getDefaultRoutineKey(
    routines: { home?: RoutinePlace; college?: RoutinePlace },
    nowMinutes: number
): 'home' | 'college' | null {
    const hasHome = Boolean(routines.home);
    const hasCollege = Boolean(routines.college);
    if (hasHome && !hasCollege) return 'home';
    if (!hasHome && hasCollege) return 'college';
    if (!hasHome && !hasCollege) return null;
    // Morning (04:00 - 13:59 IST) defaults to College; afternoon/evening/night defaults to Home
    return nowMinutes >= 240 && nowMinutes < 840 ? 'college' : 'home';
}

export function getGreetingKey(
    nowMinutes: number,
    hasCollege: boolean
): 'greetMorningCollege' | 'greetMorning' | 'greetAfternoon' | 'greetEvening' | 'greetNight' {
    if (nowMinutes >= 300 && nowMinutes < 660) {
        return hasCollege ? 'greetMorningCollege' : 'greetMorning';
    }
    if (nowMinutes >= 660 && nowMinutes < 990) {
        return 'greetAfternoon';
    }
    if (nowMinutes >= 990 && nowMinutes < 1260) {
        return 'greetEvening';
    }
    return 'greetNight';
}

export function formatShortDistance(meters: number): string {
    if (meters < 1000) return `${Math.round(meters)} m`;
    return `${(meters / 1000).toFixed(1)} km`;
}

export function formatClockFromTimestamp(ts: number): string {
    const parts = getIstParts(new Date(ts));
    return formatMinutesAsClock(parts.totalMinutes);
}

export function buildTripShareMessage(opts: {
    routeId?: string;
    fromStop?: string;
    destination?: string;
    etaMinutes?: number | null;
    scheduledTime?: string | null;
    lastBus?: boolean;
}): string {
    const bits: string[] = [];
    if (opts.routeId && opts.fromStop) {
        bits.push(`I'm taking BMTC ${opts.routeId} from ${opts.fromStop}`);
    } else if (opts.fromStop) {
        bits.push(`I'm heading out from ${opts.fromStop}`);
    } else {
        bits.push(`I'm on my way home`);
    }

    if (opts.destination) {
        bits[0] += ` toward ${opts.destination}`;
    }
    bits[0] += '.';

    if (typeof opts.etaMinutes === 'number') {
        bits.push(
            opts.etaMinutes <= 0
                ? 'The bus is arriving now.'
                : `Next bus is about ${opts.etaMinutes} min away.`
        );
    } else if (opts.scheduledTime) {
        bits.push(
            opts.lastBus
                ? `It's the last bus around ${opts.scheduledTime} (scheduled).`
                : `Scheduled around ${opts.scheduledTime}.`
        );
    } else {
        bits.push("I'll message once I board.");
    }

    return bits.join(' ');
}
