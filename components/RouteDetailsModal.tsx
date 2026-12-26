import { View, Text, StyleSheet, Pressable, Modal, ScrollView, ActivityIndicator, Platform, Share, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useState, useEffect, useMemo } from 'react';
import { useRouter } from 'expo-router';
import { getRouteDetailsAPI, getLiveVehiclesAPI } from '../utils/api';
import { isRouteSaved, toggleSavedRoute } from '../utils/storage';
import type { LiveVehicle, RouteDetailDirection, RouteDetailsResult } from '../types/database';

let BlurView: any = null;
if (Platform.OS !== 'web') {
    BlurView = require('expo-blur').BlurView;
}

const LINE_COLOR = '#F43F5E';
const CHEVRON_COLOR = '#9F1239';
const MODAL_BG = '#FAF8F5';
const TRACK_WIDTH = 3;
const DOT_SIZE = 14;
const LANE_WIDTH = 28;
const CENTER_GAP = 12;
// Distance between track centers = LANE_WIDTH/2 + CENTER_GAP + LANE_WIDTH/2 = 40
// Arch outer width = 40 + TRACK_WIDTH = 43 so both 3px borders overlap each track exactly
const ARCH_WIDTH = LANE_WIDTH + CENTER_GAP + TRACK_WIDTH;

interface RouteDetailsModalProps {
    visible: boolean;
    routeId: string;
    highlightStopName?: string;
    onClose: () => void;
}

type StopEntry = {
    name: string;
    stop_id: string | null;
    stop_sequence: number;
};

type BusPlacement = {
    buses: LiveVehicle[];
};

function matchesStop(a?: string | null, b?: string | null): boolean {
    if (!a || !b) return false;
    return a.trim().toLowerCase() === b.trim().toLowerCase();
}

function buildLoopPair(directions: RouteDetailDirection[]): {
    apexStop: string;
    apexStopId: string | null;
    upDir: RouteDetailDirection;
    downDir: RouteDetailDirection;
    leftStops: StopEntry[];
    rightStops: StopEntry[];
} | null {
    if (directions.length < 2) return null;

    const upDir = directions[0];
    const downDir =
        directions.find(
            (d, idx) =>
                idx > 0 &&
                (matchesStop(d.first_stop, upDir.last_stop) ||
                    matchesStop(d.last_stop, upDir.first_stop))
        ) || directions[1];

    if (upDir.stops.length < 2 || downDir.stops.length < 2) return null;

    const lastUp = upDir.stops[upDir.stops.length - 1];
    const apexStop = upDir.last_stop || lastUp.name;
    const apexStopId = lastUp.stop_id;

    // Right column climbs UP from origin (bottom) toward apex (top)
    const rightStops = upDir.stops.slice(0, -1).reverse();

    // Left column descends DOWN from apex (top) toward destination (bottom)
    const leftStartsAtApex = matchesStop(downDir.stops[0]?.name, apexStop);
    const leftStops = leftStartsAtApex ? downDir.stops.slice(1) : downDir.stops;

    if (leftStops.length === 0 || rightStops.length === 0) return null;

    return { apexStop, apexStopId, upDir, downDir, leftStops, rightStops };
}

function findStopIndex(stops: StopEntry[], vehicle: LiveVehicle): number {
    if (vehicle.next_stop_id) {
        const byId = stops.findIndex((s) => s.stop_id === vehicle.next_stop_id);
        if (byId !== -1) return byId;
    }
    if (vehicle.next_stop_name) {
        const byName = stops.findIndex((s) => matchesStop(s.name, vehicle.next_stop_name));
        if (byName !== -1) return byName;
    }
    return -1;
}

export default function RouteDetailsModal({
    visible,
    routeId,
    highlightStopName,
    onClose,
}: RouteDetailsModalProps) {
    const { height } = useWindowDimensions();
    const router = useRouter();
    const [routeData, setRouteData] = useState<RouteDetailsResult | null>(null);
    const [liveVehicles, setLiveVehicles] = useState<LiveVehicle[]>([]);
    const [loading, setLoading] = useState(false);
    const [loadingLive, setLoadingLive] = useState(false);
    const [routePinned, setRoutePinned] = useState(false);
    const [copiedShare, setCopiedShare] = useState(false);

    const handleShareRoute = async () => {
        const encoded = encodeURIComponent(routeId);
        const shareUrl =
            Platform.OS === 'web' && typeof window !== 'undefined'
                ? `${window.location.origin}/maps?routeId=${encoded}`
                : `https://openbmtc.app/maps?routeId=${encoded}`;
        try {
            if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.clipboard) {
                await navigator.clipboard.writeText(shareUrl);
                setCopiedShare(true);
                setTimeout(() => setCopiedShare(false), 1600);
            } else {
                await Share.share({
                    message: `Track BMTC route ${routeId} live on OpenBMTC: ${shareUrl}`,
                });
            }
        } catch {
            // Ignore dismissed share sheet
        }
    };

    useEffect(() => {
        if (!visible || !routeId) return;
        let cancelled = false;
        isRouteSaved(routeId).then((saved) => {
            if (!cancelled) setRoutePinned(saved);
        });

        const loadRouteDetails = async () => {
            setLoading(true);
            setRouteData(null);
            try {
                const data = await getRouteDetailsAPI(routeId);
                if (!cancelled) setRouteData(data);
            } catch (error) {
                console.error('Error loading route details:', error);
            } finally {
                if (!cancelled) setLoading(false);
            }
        };

        const loadLive = async () => {
            setLoadingLive(true);
            try {
                const res = await getLiveVehiclesAPI(routeId);
                if (!cancelled) setLiveVehicles(res.vehicles || []);
            } catch {
                if (!cancelled) setLiveVehicles([]);
            } finally {
                if (!cancelled) setLoadingLive(false);
            }
        };

        void loadRouteDetails();
        void loadLive();

        const liveTimer = setInterval(() => {
            void loadLive();
        }, 12000);

        return () => {
            cancelled = true;
            clearInterval(liveTimer);
        };
    }, [visible, routeId]);

    const handleRetry = async () => {
        setLoading(true);
        setRouteData(null);
        try {
            const data = await getRouteDetailsAPI(routeId);
            setRouteData(data);
        } catch (error) {
            console.error('Error loading route details:', error);
        } finally {
            setLoading(false);
        }
    };

    const directions = routeData?.directions || [];
    const primaryDir = directions[0];
    const loop = useMemo(() => buildLoopPair(directions), [directions]);

    // Map each live bus onto its exact stop position on left (DOWN), right (UP), apex, or single track
    const busPositions = useMemo(() => {
        const leftMap = new Map<number, BusPlacement>();
        const rightMap = new Map<number, BusPlacement>();
        const singleMap = new Map<number, BusPlacement>();
        const apexBuses: LiveVehicle[] = [];

        const pushTo = (map: Map<number, BusPlacement>, idx: number, v: LiveVehicle) => {
            const existing = map.get(idx);
            if (existing) {
                existing.buses.push(v);
            } else {
                map.set(idx, { buses: [v] });
            }
        };

        if (loop) {
            for (const v of liveVehicles) {
                const onDown = v.route_id === loop.downDir.chalo_route_id;
                const onUp = v.route_id === loop.upDir.chalo_route_id;

                if (
                    (loop.apexStopId && v.next_stop_id === loop.apexStopId) ||
                    matchesStop(v.next_stop_name, loop.apexStop)
                ) {
                    apexBuses.push(v);
                    continue;
                }

                if (onDown) {
                    const idx = findStopIndex(loop.leftStops, v);
                    if (idx !== -1) pushTo(leftMap, idx, v);
                    continue;
                }
                if (onUp) {
                    const idx = findStopIndex(loop.rightStops, v);
                    if (idx !== -1) pushTo(rightMap, idx, v);
                    continue;
                }

                // Fallback for short-turn/variant route_ids: match by stop id/name
                const rIdx = findStopIndex(loop.rightStops, v);
                if (rIdx !== -1) {
                    pushTo(rightMap, rIdx, v);
                } else {
                    const lIdx = findStopIndex(loop.leftStops, v);
                    if (lIdx !== -1) pushTo(leftMap, lIdx, v);
                }
            }
        } else if (primaryDir) {
            for (const v of liveVehicles) {
                const idx = findStopIndex(primaryDir.stops, v);
                if (idx !== -1) pushTo(singleMap, idx, v);
            }
        }

        return { leftMap, rightMap, singleMap, apexBuses };
    }, [loop, primaryDir, liveVehicles]);

    if (!visible) return null;

    const serviceType = (primaryDir?.service_type || 'Ordinary').toUpperCase();
    const totalStops = loop
        ? Math.max(primaryDir?.stops.length || 0, directions[1]?.stops.length || 0)
        : primaryDir?.stops.length || 0;

    const renderBusIcon = (buses: LiveVehicle[]) => {
        const anyMoving = buses.some((b) => !b.halted);
        return (
            <View
                style={[
                    styles.busMarker,
                    anyMoving ? styles.busMarkerMoving : styles.busMarkerHalted,
                ]}
            >
                <Ionicons name="bus" size={12} color="#FFFFFF" />
                {buses.length > 1 && (
                    <View style={styles.busCountBadge}>
                        <Text style={styles.busCountText}>{buses.length}</Text>
                    </View>
                )}
            </View>
        );
    };

    const renderTrackStop = (
        stop: StopEntry,
        index: number,
        total: number,
        side: 'left' | 'right'
    ) => {
        const isBottom = index === total - 1;
        const isTop = index === 0;
        const isHighlighted = matchesStop(stop.name, highlightStopName);
        const placement =
            side === 'left'
                ? busPositions.leftMap.get(index)
                : busPositions.rightMap.get(index);
        const busesHere = placement?.buses || [];
        const hasBus = busesHere.length > 0;
        const showTopSegment = loop !== null || !isTop;
        const showBottomSegment = !isBottom;
        const chevronName = side === 'left' ? 'chevron-down' : 'chevron-up';

        const dotLane = (
            <View style={styles.dotLane}>
                {/* Upper vertical connector */}
                <View style={styles.segmentSlot}>
                    {showTopSegment && <View style={styles.trackSegment} />}
                    {hasBus && side === 'left' ? (
                        renderBusIcon(busesHere)
                    ) : (
                        showTopSegment &&
                        !isTop && (
                            <View style={styles.chevronBadge}>
                                <Ionicons name={chevronName} size={13} color={CHEVRON_COLOR} />
                            </View>
                        )
                    )}
                </View>

                {/* Stop dot (replaced by bus icon if bus is at the bottom origin of UP track) */}
                {hasBus && side === 'right' && isBottom ? (
                    renderBusIcon(busesHere)
                ) : (
                    <View
                        style={[
                            styles.stopDot,
                            isBottom && styles.stopDotTerminal,
                            isHighlighted && styles.stopDotHighlighted,
                        ]}
                    />
                )}

                {/* Lower vertical connector */}
                <View style={styles.segmentSlot}>
                    {showBottomSegment && <View style={styles.trackSegment} />}
                    {hasBus && side === 'right' && !isBottom && renderBusIcon(busesHere)}
                </View>
            </View>
        );

        const label = (
            <View
                style={[
                    styles.labelWrap,
                    side === 'left' ? styles.labelWrapLeft : styles.labelWrapRight,
                ]}
            >
                <Text
                    style={[
                        styles.stopName,
                        side === 'left' ? styles.stopNameLeft : styles.stopNameRight,
                        isBottom && styles.stopNameBold,
                        isHighlighted && styles.stopNameHighlighted,
                    ]}
                >
                    {stop.name}
                </Text>
                {hasBus && (
                    <Text
                        style={[
                            styles.busTagText,
                            side === 'left' ? styles.stopNameLeft : styles.stopNameRight,
                        ]}
                    >
                        {busesHere.map((b) => b.vehicle_no).join(', ')}
                    </Text>
                )}
            </View>
        );

        return (
            <View
                key={`${side}-${stop.stop_id || stop.name}-${index}`}
                style={styles.loopStopRow}
            >
                {side === 'left' ? (
                    <>
                        {label}
                        {dotLane}
                    </>
                ) : (
                    <>
                        {dotLane}
                        {label}
                    </>
                )}
            </View>
        );
    };

    const modalContent = (
        <>
            {/* Header */}
            <View style={styles.header}>
                <View style={styles.routeBadge}>
                    <Text style={styles.routeBadgeText}>{routeId}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                    <Pressable
                        style={({ pressed }) => [
                            styles.closeButton,
                            pressed && styles.closeButtonPressed,
                        ]}
                        onPress={() => {
                            onClose();
                            router.push({ pathname: '/maps', params: { routeId } });
                        }}
                        accessibilityLabel="Show on map"
                    >
                        <Ionicons name="map-outline" size={18} color="#1F2937" />
                    </Pressable>
                    <Pressable
                        style={({ pressed }) => [
                            styles.closeButton,
                            copiedShare && { backgroundColor: '#A8E5BC' },
                            pressed && styles.closeButtonPressed,
                        ]}
                        onPress={() => void handleShareRoute()}
                        accessibilityLabel="Share route link"
                    >
                        <Ionicons
                            name={copiedShare ? 'checkmark' : 'share-outline'}
                            size={18}
                            color="#1F2937"
                        />
                    </Pressable>
                    <Pressable
                        style={({ pressed }) => [
                            styles.closeButton,
                            routePinned && { backgroundColor: '#FFE89A' },
                            pressed && styles.closeButtonPressed,
                        ]}
                        onPress={async () => {
                            const saved = await toggleSavedRoute(routeId);
                            setRoutePinned(saved);
                        }}
                        accessibilityLabel="Pin route"
                    >
                        <Ionicons
                            name={routePinned ? 'bookmark' : 'bookmark-outline'}
                            size={18}
                            color="#1F2937"
                        />
                    </Pressable>
                    <Pressable
                        style={({ pressed }) => [
                            styles.closeButton,
                            pressed && styles.closeButtonPressed,
                        ]}
                        onPress={onClose}
                    >
                        <Ionicons name="close" size={24} color="#1F2937" />
                    </Pressable>
                </View>
            </View>

            {/* Loading State */}
            {loading && (
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color="#1F2937" />
                    <Text style={styles.loadingText}>Loading route details...</Text>
                </View>
            )}

            {/* Content */}
            {!loading && primaryDir && primaryDir.stops.length > 0 && (
                <View style={styles.bodyFlex}>
                    {/* Metadata strip */}
                    <View style={styles.titleContainer}>
                        <View style={styles.statsContainer}>
                            <View style={styles.stat}>
                                <Ionicons name="location" size={14} color="#6B7280" />
                                <Text style={styles.statText}>{totalStops} STOPS</Text>
                            </View>
                            <View style={styles.statDivider} />
                            <View style={styles.stat}>
                                <Ionicons name="bus" size={14} color="#6B7280" />
                                <Text style={styles.statText}>{serviceType}</Text>
                            </View>
                            <View style={styles.statDivider} />
                            <View style={styles.stat}>
                                <Ionicons
                                    name="radio"
                                    size={14}
                                    color={liveVehicles.length > 0 ? '#10B981' : '#6B7280'}
                                />
                                <Text style={styles.statText}>
                                    {loadingLive && liveVehicles.length === 0
                                        ? 'CHECKING'
                                        : `${liveVehicles.length} LIVE`}
                                </Text>
                            </View>
                        </View>
                        {liveVehicles.length > 0 && (
                            <View style={styles.legendRow}>
                                <View style={styles.legendItem}>
                                    <View style={[styles.legendDot, { backgroundColor: '#10B981' }]} />
                                    <Text style={styles.legendText}>Moving</Text>
                                </View>
                                <View style={styles.legendItem}>
                                    <View style={[styles.legendDot, { backgroundColor: '#F59E0B' }]} />
                                    <Text style={styles.legendText}>Halted</Text>
                                </View>
                            </View>
                        )}
                    </View>

                    {/* Route diagram */}
                    <ScrollView
                        style={styles.stopsContainer}
                        contentContainerStyle={styles.stopsContent}
                        showsVerticalScrollIndicator
                    >
                        {loop ? (
                            <View style={styles.loopWrapper}>
                                {/* Top turnaround stop (shared apex) */}
                                <Text
                                    style={[
                                        styles.apexStopName,
                                        matchesStop(loop.apexStop, highlightStopName) &&
                                            styles.stopNameHighlighted,
                                    ]}
                                >
                                    {loop.apexStop}
                                </Text>
                                {busPositions.apexBuses.length > 0 && (
                                    <Text style={styles.busTagText}>
                                        {busPositions.apexBuses.map((b) => b.vehicle_no).join(', ')}
                                    </Text>
                                )}

                                {/* Smooth semicircular U-arch connecting both tracks */}
                                <View style={styles.archWrap}>
                                    <View style={styles.archCurve} />
                                    {busPositions.apexBuses.length > 0 ? (
                                        <View style={styles.apexBusWrap}>
                                            {renderBusIcon(busPositions.apexBuses)}
                                        </View>
                                    ) : (
                                        <View
                                            style={[
                                                styles.apexDot,
                                                matchesStop(loop.apexStop, highlightStopName) &&
                                                    styles.stopDotHighlighted,
                                            ]}
                                        />
                                    )}
                                </View>

                                {/* Bidirectional columns: Left descends (↓), Right climbs (↑) */}
                                <View style={styles.columnsRow}>
                                    <View style={styles.loopColumn}>
                                        {loop.leftStops.map((stop, idx) =>
                                            renderTrackStop(stop, idx, loop.leftStops.length, 'left')
                                        )}
                                    </View>
                                    <View style={styles.centerGap} />
                                    <View style={styles.loopColumn}>
                                        {loop.rightStops.map((stop, idx) =>
                                            renderTrackStop(stop, idx, loop.rightStops.length, 'right')
                                        )}
                                    </View>
                                </View>
                            </View>
                        ) : (
                            /* Single-direction fallback */
                            <View style={styles.singleWrapper}>
                                {primaryDir.stops.map((stop, index) => {
                                    const isFirst = index === 0;
                                    const isLast = index === primaryDir.stops.length - 1;
                                    const isHighlighted = matchesStop(stop.name, highlightStopName);
                                    const busesHere = busPositions.singleMap.get(index)?.buses || [];
                                    const hasBus = busesHere.length > 0;

                                    return (
                                        <View
                                            key={`single-${stop.stop_id || stop.name}-${index}`}
                                            style={styles.loopStopRow}
                                        >
                                            <View style={styles.dotLane}>
                                                <View style={styles.segmentSlot}>
                                                    {!isFirst && <View style={styles.trackSegment} />}
                                                    {hasBus && !isFirst ? (
                                                        renderBusIcon(busesHere)
                                                    ) : (
                                                        !isFirst && (
                                                            <View style={styles.chevronBadge}>
                                                                <Ionicons
                                                                    name="chevron-down"
                                                                    size={13}
                                                                    color={CHEVRON_COLOR}
                                                                />
                                                            </View>
                                                        )
                                                    )}
                                                </View>
                                                {hasBus && isFirst ? (
                                                    renderBusIcon(busesHere)
                                                ) : (
                                                    <View
                                                        style={[
                                                            styles.stopDot,
                                                            (isFirst || isLast) && styles.stopDotTerminal,
                                                            isHighlighted && styles.stopDotHighlighted,
                                                        ]}
                                                    />
                                                )}
                                                <View style={styles.segmentSlot}>
                                                    {!isLast && <View style={styles.trackSegment} />}
                                                </View>
                                            </View>
                                            <View style={[styles.labelWrap, styles.labelWrapRight]}>
                                                <Text
                                                    style={[
                                                        styles.stopName,
                                                        styles.stopNameRight,
                                                        (isFirst || isLast) && styles.stopNameBold,
                                                        isHighlighted && styles.stopNameHighlighted,
                                                    ]}
                                                >
                                                    {stop.name}
                                                </Text>
                                                {hasBus && (
                                                    <Text style={[styles.busTagText, styles.stopNameRight]}>
                                                        {busesHere.map((b) => b.vehicle_no).join(', ')}
                                                    </Text>
                                                )}
                                            </View>
                                        </View>
                                    );
                                })}
                            </View>
                        )}
                    </ScrollView>
                </View>
            )}

            {/* Error State */}
            {!loading && (!routeData || !primaryDir || primaryDir.stops.length === 0) && (
                <View style={styles.errorContainer}>
                    <Ionicons name="alert-circle" size={48} color="#EF4444" />
                    <Text style={styles.errorText}>Failed to load route details</Text>
                    <Pressable
                        style={({ pressed }) => [
                            styles.retryButton,
                            pressed && styles.retryButtonPressed,
                        ]}
                        onPress={handleRetry}
                    >
                        <Text style={styles.retryButtonText}>Retry</Text>
                    </Pressable>
                </View>
            )}
        </>
    );

    const maxModalHeight = Math.round(height * 0.85);

    return (
        <Modal
            visible={visible}
            transparent
            animationType="fade"
            onRequestClose={onClose}
        >
            {Platform.OS === 'web' ? (
                <View style={[styles.blurView, { backgroundColor: 'rgba(0, 0, 0, 0.4)' }]}>
                    <View style={styles.modalContainer}>
                        <View style={[styles.modal, { maxHeight: maxModalHeight }]}>{modalContent}</View>
                    </View>
                </View>
            ) : BlurView ? (
                <BlurView intensity={20} style={styles.blurView}>
                    <View style={styles.modalContainer}>
                        <View style={[styles.modal, { maxHeight: maxModalHeight }]}>{modalContent}</View>
                    </View>
                </BlurView>
            ) : (
                <View style={[styles.blurView, { backgroundColor: 'rgba(0, 0, 0, 0.5)' }]}>
                    <View style={styles.modalContainer}>
                        <View style={[styles.modal, { maxHeight: maxModalHeight }]}>{modalContent}</View>
                    </View>
                </View>
            )}
        </Modal>
    );
}

const styles = StyleSheet.create({
    blurView: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 24,
    },
    modalContainer: {
        width: '92%',
        maxWidth: 440,
        maxHeight: '100%',
    },
    modal: {
        maxHeight: '100%',
        backgroundColor: MODAL_BG,
        borderRadius: 24,
        borderWidth: 3,
        borderColor: '#2D3748',
        overflow: 'hidden',
    },
    bodyFlex: {
        flexShrink: 1,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 16,
        borderBottomWidth: 2,
        borderBottomColor: '#E5E7EB',
    },
    routeBadge: {
        backgroundColor: '#A8E5BC',
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
    },
    routeBadgeText: {
        fontSize: 16,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },
    closeButton: {
        width: 36,
        height: 36,
        borderRadius: 10,
        backgroundColor: '#E5E7EB',
        borderWidth: 2,
        borderColor: '#2D3748',
        alignItems: 'center',
        justifyContent: 'center',
    },
    closeButtonPressed: {
        backgroundColor: '#D1D5DB',
    },
    titleContainer: {
        paddingHorizontal: 16,
        paddingVertical: 12,
        borderBottomWidth: 2,
        borderBottomColor: '#E5E7EB',
        gap: 6,
    },
    statsContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    stat: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    statText: {
        fontSize: 11,
        fontFamily: 'Poppins_500Medium',
        color: '#6B7280',
        letterSpacing: 0.5,
    },
    statDivider: {
        width: 1,
        height: 12,
        backgroundColor: '#D1D5DB',
    },
    legendRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 14,
    },
    legendItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
    },
    legendDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
    },
    legendText: {
        fontSize: 11,
        fontFamily: 'Poppins_500Medium',
        color: '#6B7280',
    },
    stopsContainer: {
        flexShrink: 1,
    },
    stopsContent: {
        paddingHorizontal: 14,
        paddingTop: 20,
        paddingBottom: 40,
    },
    // U-shaped bidirectional loop
    loopWrapper: {
        alignItems: 'center',
    },
    apexStopName: {
        fontSize: 16,
        fontFamily: 'Poppins_700Bold',
        color: '#111827',
        textAlign: 'center',
        marginBottom: 4,
        paddingHorizontal: 16,
    },
    archWrap: {
        width: ARCH_WIDTH,
        height: 26,
        marginTop: 12,
        alignItems: 'center',
        justifyContent: 'flex-start',
    },
    archCurve: {
        width: ARCH_WIDTH,
        height: 26,
        borderTopWidth: TRACK_WIDTH,
        borderLeftWidth: TRACK_WIDTH,
        borderRightWidth: TRACK_WIDTH,
        borderColor: LINE_COLOR,
        borderTopLeftRadius: ARCH_WIDTH / 2,
        borderTopRightRadius: ARCH_WIDTH / 2,
    },
    apexDot: {
        position: 'absolute',
        top: -(DOT_SIZE / 2 - TRACK_WIDTH / 2),
        width: DOT_SIZE,
        height: DOT_SIZE,
        borderRadius: DOT_SIZE / 2,
        borderWidth: 3,
        borderColor: LINE_COLOR,
        backgroundColor: MODAL_BG,
    },
    apexBusWrap: {
        position: 'absolute',
        top: -11,
        zIndex: 4,
    },
    columnsRow: {
        flexDirection: 'row',
        alignItems: 'stretch',
        width: '100%',
    },
    loopColumn: {
        flex: 1,
        justifyContent: 'space-between',
    },
    centerGap: {
        width: CENTER_GAP,
    },
    loopStopRow: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'stretch',
        minHeight: 58,
    },
    dotLane: {
        width: LANE_WIDTH,
        alignItems: 'center',
    },
    segmentSlot: {
        flex: 1,
        width: LANE_WIDTH,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 20,
    },
    trackSegment: {
        position: 'absolute',
        top: 0,
        bottom: 0,
        width: TRACK_WIDTH,
        backgroundColor: LINE_COLOR,
    },
    chevronBadge: {
        width: 14,
        height: 14,
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 1,
    },
    busMarker: {
        width: 24,
        height: 24,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 3,
    },
    busMarkerMoving: {
        backgroundColor: '#10B981',
    },
    busMarkerHalted: {
        backgroundColor: '#F59E0B',
    },
    busCountBadge: {
        position: 'absolute',
        top: -5,
        right: -5,
        minWidth: 14,
        height: 14,
        borderRadius: 7,
        backgroundColor: '#2D3748',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 3,
    },
    busCountText: {
        fontSize: 9,
        fontFamily: 'Poppins_700Bold',
        color: '#FAF8F5',
    },
    stopDot: {
        width: DOT_SIZE,
        height: DOT_SIZE,
        borderRadius: DOT_SIZE / 2,
        borderWidth: 3,
        borderColor: LINE_COLOR,
        backgroundColor: MODAL_BG,
        zIndex: 2,
    },
    stopDotTerminal: {
        width: DOT_SIZE + 2,
        height: DOT_SIZE + 2,
        borderRadius: (DOT_SIZE + 2) / 2,
    },
    stopDotHighlighted: {
        backgroundColor: LINE_COLOR,
    },
    labelWrap: {
        flex: 1,
        justifyContent: 'center',
        paddingVertical: 8,
    },
    labelWrapLeft: {
        paddingRight: 8,
        alignItems: 'flex-end',
    },
    labelWrapRight: {
        paddingLeft: 8,
        alignItems: 'flex-start',
    },
    stopName: {
        fontSize: 13,
        fontFamily: 'Poppins_400Regular',
        color: '#1F2937',
        lineHeight: 18,
    },
    stopNameLeft: {
        textAlign: 'right',
    },
    stopNameRight: {
        textAlign: 'left',
    },
    stopNameBold: {
        fontFamily: 'Poppins_700Bold',
        fontSize: 13.5,
        color: '#111827',
    },
    stopNameHighlighted: {
        color: LINE_COLOR,
        fontFamily: 'Poppins_600SemiBold',
    },
    busTagText: {
        fontSize: 10.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#059669',
        marginTop: 2,
    },
    // Single-direction layout
    singleWrapper: {
        paddingHorizontal: 12,
    },
    loadingContainer: {
        padding: 60,
        alignItems: 'center',
        justifyContent: 'center',
    },
    loadingText: {
        marginTop: 16,
        fontSize: 14,
        fontFamily: 'Poppins_500Medium',
        color: '#6B7280',
    },
    errorContainer: {
        padding: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    errorText: {
        marginTop: 16,
        marginBottom: 20,
        fontSize: 14,
        fontFamily: 'Poppins_500Medium',
        color: '#EF4444',
        textAlign: 'center',
    },
    retryButton: {
        backgroundColor: '#1F2937',
        paddingHorizontal: 24,
        paddingVertical: 12,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
    },
    retryButtonPressed: {
        backgroundColor: '#374151',
    },
    retryButtonText: {
        fontSize: 14,
        fontFamily: 'Poppins_600SemiBold',
        color: MODAL_BG,
    },
});
