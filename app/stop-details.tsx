import { View, Text, StyleSheet, Pressable, FlatList, ActivityIndicator, useWindowDimensions } from 'react-native';
import { SafeAreaView, Edge, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useEffect, useMemo, useState } from 'react';
import { useLocalSearchParams, useRouter } from 'expo-router';
import type { Stop, LiveEta } from '../types/database';
import { getStopById, getStopByName, getRouteEndpoints, getLiveEtaAPI, RouteEndpoints } from '../utils/api';
import {
    loadSavedStore,
    makeCommuteKey,
    toggleSavedCommute,
    toggleSavedStop,
} from '../utils/storage';
import RouteDetailsModal from '../components/RouteDetailsModal';
import { useLanguage, fontForText } from '../utils/preferences';

type RouteSummary = RouteEndpoints & { error?: boolean };

export default function StopDetailsScreen() {
    const { width } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const params = useLocalSearchParams();
    const rawId = typeof params.id === 'string' ? params.id : Array.isArray(params.id) ? params.id[0] : '';
    const rawName = typeof params.name === 'string' ? params.name : Array.isArray(params.name) ? params.name[0] : '';
    const stopId = useMemo(() => rawId?.trim() || '', [rawId]);
    const stopName = useMemo(() => rawName?.trim() || '', [rawName]);

    const [stop, setStop] = useState<Stop | null>(null);
    const [routeIds, setRouteIds] = useState<string[]>([]);
    const [loadedCount, setLoadedCount] = useState(24);
    const [routeSummaries, setRouteSummaries] = useState<Record<string, RouteSummary>>({});
    const [routeEtas, setRouteEtas] = useState<Record<string, LiveEta[]>>({});
    const [loadingEtas, setLoadingEtas] = useState(false);
    const [stopPinned, setStopPinned] = useState(false);
    const [pinnedCommutes, setPinnedCommutes] = useState<Set<string>>(new Set());
    const [loadingStop, setLoadingStop] = useState(false);
    const [loadingRoutes, setLoadingRoutes] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
    const [modalVisible, setModalVisible] = useState(false);
    const { stopPrimaryName, stopSecondaryName, t, font, lang } = useLanguage();

    const isSmallPhone = width < 375;
    const isTablet = width >= 768;
    const isLargeTablet = width >= 1024;

    const horizontalPadding = isLargeTablet ? 48 : isTablet ? 32 : isSmallPhone ? 16 : 20;
    const titleSize = isTablet ? 40 : isSmallPhone ? 30 : 36;

    useEffect(() => {
        if (!stopId && !stopName) {
            setError('Stop not found');
            setStop(null);
            return;
        }

        const loadStop = async () => {
            setLoadingStop(true);
            setError(null);
            try {
                const found = stopId
                    ? await getStopById(stopId, stopName)
                    : await getStopByName(stopName);
                if (!found) {
                    setError('Stop not found');
                    setStop(null);
                    return;
                }
                setStop(found);
            } catch (err) {
                console.error('Error loading stop details:', err);
                setError('Failed to load stop details');
                setStop(null);
            } finally {
                setLoadingStop(false);
            }
        };

        loadStop();
    }, [stopId, stopName]);

    useEffect(() => {
        if (!stop) return;

        let cancelled = false;
        const uniqueRoutes = Array.from(new Set((stop.route_list || []).filter(Boolean)));

        setRouteIds(uniqueRoutes);
        setLoadedCount(24);
        setRouteSummaries({});
        setRouteEtas({});
        setLoadingRoutes(true);

        const chaloStopId = stop.chalo_stop_id || stop.stop_ids?.[0] || null;
        const initialRoutes = uniqueRoutes.slice(0, 24);

        loadSavedStore().then((store) => {
            if (cancelled) return;
            setStopPinned(store.stops.some((s) => s.name.toLowerCase() === stop.name.toLowerCase()));
            setPinnedCommutes(new Set(store.commutes.map((c) => c.key)));
        });

        const loadRoutes = async () => {
            const batchSize = 6;
            for (let i = 0; i < initialRoutes.length; i += batchSize) {
                const batch = initialRoutes.slice(i, i + batchSize);
                const results = await Promise.all(
                    batch.map(async routeId => {
                        try {
                            return await getRouteEndpoints(routeId);
                        } catch (err) {
                            console.error(`Error loading route ${routeId}:`, err);
                            return { routeId, from: '', to: '', isCircular: false, stopCount: 0, error: true };
                        }
                    })
                );

                if (cancelled) return;

                setRouteSummaries(prev => {
                    const next = { ...prev };
                    results.forEach(result => {
                        next[result.routeId] = result;
                    });
                    return next;
                });
            }

            if (!cancelled) {
                setLoadingRoutes(false);
            }
        };

        // Load live ETAs for the first 8 routes serving this stop
        const loadEtas = async () => {
            if (!chaloStopId) return;
            setLoadingEtas(true);
            try {
                const topRoutes = uniqueRoutes.slice(0, 8);
                const results = await Promise.all(
                    topRoutes.map(async routeId => {
                        try {
                            const res = await getLiveEtaAPI(chaloStopId, routeId);
                            return [routeId, res.arrivals || []] as [string, LiveEta[]];
                        } catch {
                            return [routeId, []] as [string, LiveEta[]];
                        }
                    })
                );
                if (cancelled) return;
                const nextEtas: Record<string, LiveEta[]> = {};
                results.forEach(([routeId, arrivals]) => {
                    if (arrivals.length > 0) nextEtas[routeId] = arrivals;
                });
                setRouteEtas(nextEtas);
            } finally {
                if (!cancelled) setLoadingEtas(false);
            }
        };

        void loadRoutes();
        void loadEtas();

        return () => {
            cancelled = true;
        };
    }, [stop]);

    const loadMoreRouteSummaries = async () => {
        if (loadedCount >= routeIds.length || loadingRoutes) return;
        const nextBatch = routeIds.slice(loadedCount, loadedCount + 12);
        if (nextBatch.length === 0) return;
        setLoadedCount((prev) => prev + nextBatch.length);
        setLoadingRoutes(true);
        try {
            const results = await Promise.all(
                nextBatch.map(async (routeId) => {
                    try {
                        return await getRouteEndpoints(routeId);
                    } catch {
                        return { routeId, from: '', to: '', isCircular: false, stopCount: 0, error: true };
                    }
                })
            );
            setRouteSummaries((prev) => {
                const next = { ...prev };
                results.forEach((r) => {
                    next[r.routeId] = r;
                });
                return next;
            });
        } finally {
            setLoadingRoutes(false);
        }
    };

    const handleRefreshEtas = async () => {
        if (!stop || loadingEtas) return;
        const chaloStopId = stop.chalo_stop_id || stop.stop_ids?.[0] || null;
        if (!chaloStopId) return;
        setLoadingEtas(true);
        try {
            const topRoutes = routeIds.slice(0, 8);
            const results = await Promise.all(
                topRoutes.map(async (routeId) => {
                    try {
                        const res = await getLiveEtaAPI(chaloStopId, routeId);
                        return [routeId, res.arrivals || []] as [string, LiveEta[]];
                    } catch {
                        return [routeId, []] as [string, LiveEta[]];
                    }
                })
            );
            const nextEtas: Record<string, LiveEta[]> = {};
            results.forEach(([r, arr]) => {
                if (arr.length > 0) nextEtas[r] = arr;
            });
            setRouteEtas(nextEtas);
        } finally {
            setLoadingEtas(false);
        }
    };

    const handleTogglePinStop = async () => {
        if (!stop) return;
        const saved = await toggleSavedStop({
            id: stop.chalo_stop_id || stop.stop_ids?.[0] || stop.id || stop.name,
            name: stop.name,
            name_kn: stop.name_kn ?? null,
            route_count: routeIds.length,
        });
        setStopPinned(saved);
    };

    const handleTogglePinCommute = async (routeId: string) => {
        if (!stop) return;
        const chaloStopId = stop.chalo_stop_id || stop.stop_ids?.[0] || stop.id;
        if (!chaloStopId) return;
        const key = makeCommuteKey(chaloStopId, routeId);
        const nowSaved = await toggleSavedCommute({
            stopId: chaloStopId,
            stopName: stop.name,
            routeId,
        });
        setPinnedCommutes((prev) => {
            const next = new Set(prev);
            if (nowSaved) next.add(key);
            else next.delete(key);
            return next;
        });
    };

    // Sort routes with approaching live buses to the top (soonest ETA first)
    const sortedRouteIds = useMemo(() => {
        const visible = routeIds.slice(0, loadedCount);
        return [...visible].sort((a, b) => {
            const etaA = routeEtas[a]?.[0]?.eta_seconds;
            const etaB = routeEtas[b]?.[0]?.eta_seconds;
            const hasA = typeof etaA === 'number';
            const hasB = typeof etaB === 'number';
            if (hasA && hasB) return etaA - etaB;
            if (hasA) return -1;
            if (hasB) return 1;
            return 0;
        });
    }, [routeIds, loadedCount, routeEtas]);

    const renderRouteItem = ({ item }: { item: string }) => {
        const summary = routeSummaries[item];
        const isLoading = !summary;
        const hasError = summary?.error;
        const nextArrival = routeEtas[item]?.[0];
        const chaloStopId = stop?.chalo_stop_id || stop?.stop_ids?.[0] || stop?.id || '';
        const isPinned = chaloStopId ? pinnedCommutes.has(makeCommuteKey(chaloStopId, item)) : false;

        return (
            <Pressable
                style={({ pressed }) => [
                    styles.routeCard,
                    pressed && styles.routeCardPressed
                ]}
                onPress={() => {
                    setSelectedRouteId(item);
                    setModalVisible(true);
                }}
            >
                <View style={styles.routeCardHeader}>
                    <View style={styles.routeBadgeGroup}>
                        <View style={styles.routeBadge}>
                            <Ionicons name="bus" size={14} color="#F8FAFC" />
                            <Text style={styles.routeBadgeText}>{item}</Text>
                        </View>
                        {nextArrival && (
                            <View style={styles.liveEtaPill}>
                                <View style={styles.liveEtaDot} />
                                <Text style={styles.liveEtaText}>
                                    {nextArrival.eta_minutes <= 0 ? 'Arriving' : `${nextArrival.eta_minutes} min`}
                                    {nextArrival.distance_meters !== null
                                        ? ` · ${nextArrival.distance_meters < 1000 ? `${nextArrival.distance_meters}m` : `${(nextArrival.distance_meters / 1000).toFixed(1)}km`}`
                                        : ''}
                                </Text>
                            </View>
                        )}
                    </View>
                    <View style={styles.routeHeaderActions}>
                        <Pressable
                            style={styles.pinRouteBtn}
                            onPress={(e) => {
                                e.stopPropagation?.();
                                void handleTogglePinCommute(item);
                            }}
                            accessibilityLabel="Pin route at stop"
                        >
                            <Ionicons
                                name={isPinned ? 'star' : 'star-outline'}
                                size={18}
                                color={isPinned ? '#F59E0B' : '#9CA3AF'}
                            />
                        </Pressable>
                        <Ionicons name="chevron-forward" size={18} color="#9CA3AF" />
                    </View>
                </View>
                {!isLoading && !hasError && summary?.from && summary?.to ? (
                    <View style={styles.endpointList}>
                        <View style={styles.endpointRow}>
                            <View style={[styles.endpointDot, styles.endpointDotStart]} />
                            <Text style={styles.endpointText}>{summary.from}</Text>
                        </View>
                        <View style={styles.endpointConnector}>
                            <View style={styles.endpointLine} />
                            <Ionicons name="chevron-down" size={12} color="#F43F5E" />
                        </View>
                        <View style={styles.endpointRow}>
                            <View style={[styles.endpointDot, styles.endpointDotEnd]} />
                            <Text style={styles.endpointText}>{summary.to}</Text>
                        </View>
                    </View>
                ) : (
                    <Text style={styles.routeTitle}>
                        {hasError ? 'Route details unavailable' : 'Loading route details...'}
                    </Text>
                )}
                <Text style={styles.routeMeta}>
                    Through: {stop?.name || ''}
                    {summary?.isCircular ? ' • Circular' : ''}
                </Text>
                {summary && !summary.error && summary.stopCount > 0 && (
                    <Text style={styles.routeStops}>
                        {summary.stopCount} stops
                        {summary.serviceType && summary.serviceType !== 'Ordinary' ? ` • ${summary.serviceType}` : ''}
                    </Text>
                )}
                {isLoading && (
                    <View style={styles.routeLoading}>
                        <ActivityIndicator size="small" color="#1F2937" />
                    </View>
                )}
            </Pressable>
        );
    };

    return (
        <View style={styles.container}>
            <View style={[styles.floatingShape, styles.shape1]} />
            <View style={[styles.floatingShape, styles.shape2]} />

            <SafeAreaView edges={['top'] as Edge[]} style={styles.safeArea}>
                <View style={styles.content}>
                    <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
                        <View style={styles.headerTop}>
                            <Pressable
                                style={({ pressed }) => [
                                    styles.backButton,
                                    pressed && styles.backButtonPressed
                                ]}
                                onPress={() => router.back()}
                            >
                                <Ionicons name="arrow-back" size={24} color="#1F2937" />
                            </Pressable>
                            <Text style={[styles.title, { fontSize: titleSize, fontFamily: font('bold'), lineHeight: lang === 'kn' ? titleSize + 12 : undefined }]}>{t('stopDetailsTitle')}</Text>
                        </View>
                        <Text style={[styles.subtitle, { fontFamily: font('regular') }]}>{t('stopDetailsSub')}</Text>
                    </View>

                    <View style={[styles.body, { paddingHorizontal: horizontalPadding }]}>
                        {loadingStop && (
                            <View style={styles.loadingContainer}>
                                <ActivityIndicator size="large" color="#1F2937" />
                                <Text style={styles.loadingText}>Loading stop details...</Text>
                            </View>
                        )}

                        {!loadingStop && error && (
                            <View style={styles.errorContainer}>
                                <Ionicons name="alert-circle" size={48} color="#EF4444" />
                                <Text style={styles.errorText}>{error}</Text>
                                <Pressable
                                    style={({ pressed }) => [
                                        styles.retryButton,
                                        pressed && styles.retryButtonPressed
                                    ]}
                                    onPress={() => {
                                        if (!stopId && !stopName) return;
                                        setStop(null);
                                        setError(null);
                                        setRouteIds([]);
                                        setRouteSummaries({});
                                        setLoadingRoutes(false);
                                        setLoadingStop(true);
                                        (stopId ? getStopById(stopId, stopName) : getStopByName(stopName))
                                            .then(found => {
                                                if (!found) {
                                                    setError('Stop not found');
                                                    setStop(null);
                                                    return;
                                                }
                                                setStop(found);
                                            })
                                            .catch(err => {
                                                console.error('Error loading stop details:', err);
                                                setError('Failed to load stop details');
                                            })
                                            .finally(() => setLoadingStop(false));
                                    }}
                                >
                                    <Text style={styles.retryButtonText}>Retry</Text>
                                </Pressable>
                            </View>
                        )}

                        {!loadingStop && !error && stop && (
                            <>
                                <View style={styles.stopCard}>
                                    <View style={styles.stopIcon}>
                                        <Ionicons name="location" size={20} color="#1F2937" />
                                    </View>
                                    <View style={styles.stopCardContent}>
                                        <Text
                                            style={[
                                                styles.stopName,
                                                {
                                                    fontFamily: fontForText(stopPrimaryName(stop.name, stop.name_kn), 'semibold'),
                                                    lineHeight: lang === 'kn' ? 26 : 22,
                                                },
                                            ]}
                                        >
                                            {stopPrimaryName(stop.name, stop.name_kn)}
                                        </Text>
                                        <Text style={[styles.stopMeta, { fontFamily: fontForText(stopSecondaryName(stop.name, stop.name_kn), 'regular') }]}>
                                            {routeIds.length} route{routeIds.length !== 1 ? 's' : ''} pass through this stop
                                            {stopSecondaryName(stop.name, stop.name_kn)
                                                ? `\n${stopSecondaryName(stop.name, stop.name_kn)}`
                                                : ''}
                                        </Text>
                                    </View>
                                    <Pressable
                                        style={[styles.pinStopBtn, stopPinned && styles.pinStopBtnActive]}
                                        onPress={() => void handleTogglePinStop()}
                                        accessibilityLabel="Pin stop"
                                    >
                                        <Ionicons
                                            name={stopPinned ? 'bookmark' : 'bookmark-outline'}
                                            size={20}
                                            color="#1F2937"
                                        />
                                    </Pressable>
                                </View>

                                {routeIds.length > 0 && (
                                    <View style={styles.etaToolbar}>
                                        <Text style={styles.etaToolbarLabel}>
                                            {Object.keys(routeEtas).length > 0
                                                ? `${Object.keys(routeEtas).length} live shown first`
                                                : 'Routes'}
                                        </Text>
                                        <Pressable
                                            style={({ pressed }) => [styles.refreshEtaBtn, pressed && styles.routeCardPressed]}
                                            onPress={() => void handleRefreshEtas()}
                                            disabled={loadingEtas}
                                        >
                                            <Ionicons name="refresh" size={14} color="#1F2937" />
                                            <Text style={styles.refreshEtaText}>
                                                {loadingEtas ? 'Checking…' : 'Refresh ETAs'}
                                            </Text>
                                        </Pressable>
                                    </View>
                                )}

                                {loadingRoutes && routeIds.length === 0 && (
                                    <View style={styles.loadingContainer}>
                                        <ActivityIndicator size="large" color="#1F2937" />
                                        <Text style={styles.loadingText}>Loading routes...</Text>
                                    </View>
                                )}

                                {routeIds.length > 0 && (
                                    <FlatList
                                        data={sortedRouteIds}
                                        keyExtractor={(item) => item}
                                        renderItem={renderRouteItem}
                                        showsVerticalScrollIndicator={false}
                                        style={styles.routeList}
                                        onEndReached={() => void loadMoreRouteSummaries()}
                                        onEndReachedThreshold={0.4}
                                        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
                                    />
                                )}

                                {!loadingRoutes && routeIds.length === 0 && (
                                    <View style={styles.emptyContainer}>
                                        <Ionicons name="bus-outline" size={56} color="#D1D5DB" />
                                        <Text style={styles.emptyText}>No routes found</Text>
                                        <Text style={styles.emptySubtext}>This stop has no routes listed</Text>
                                    </View>
                                )}
                            </>
                        )}
                    </View>
                </View>
            </SafeAreaView>

            {selectedRouteId && (
                <RouteDetailsModal
                    visible={modalVisible}
                    routeId={selectedRouteId}
                    highlightStopName={stop?.name}
                    onClose={() => setModalVisible(false)}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: '#F7F4EF',
    },
    safeArea: {
        flex: 1,
    },
    content: {
        flex: 1,
    },
    floatingShape: {
        position: 'absolute',
        borderRadius: 100,
        opacity: 0.04,
    },
    shape1: {
        width: 200,
        height: 200,
        backgroundColor: '#60a5fa',
        top: '10%',
        right: -80,
    },
    shape2: {
        width: 160,
        height: 160,
        backgroundColor: '#f472b6',
        bottom: '30%',
        left: -60,
    },
    header: {
        paddingTop: 16,
        paddingBottom: 20,
    },
    headerTop: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginBottom: 4,
    },
    backButton: {
        width: 40,
        height: 40,
        borderRadius: 12,
        backgroundColor: '#FAF8F5',
        borderWidth: 2,
        borderColor: '#2D3748',
        alignItems: 'center',
        justifyContent: 'center',
    },
    backButtonPressed: {
        backgroundColor: '#E5E7EB',
    },
    title: {
        color: '#1F2937',
        fontFamily: 'Poppins_700Bold',
        letterSpacing: -0.8,
    },
    subtitle: {
        fontSize: 13,
        color: '#6B7280',
        fontFamily: 'Poppins_400Regular',
        marginLeft: 52,
    },
    body: {
        flex: 1,
    },
    routeList: {
        flex: 1,
    },
    stopCard: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#FAF8F5',
        borderRadius: 16,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        padding: 16,
        marginBottom: 16,
    },
    stopIcon: {
        width: 44,
        height: 44,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
        backgroundColor: '#A8E5BC',
    },
    stopCardContent: {
        flex: 1,
    },
    stopName: {
        fontSize: 18,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
        marginBottom: 4,
    },
    stopMeta: {
        fontSize: 13,
        fontFamily: 'Poppins_400Regular',
        color: '#6B7280',
    },
    routeCard: {
        backgroundColor: '#FAF8F5',
        borderRadius: 16,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        padding: 16,
        marginBottom: 12,
    },
    routeCardPressed: {
        backgroundColor: '#E5E7EB',
    },
    routeCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
    },
    routeBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: '#F43F5E',
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
    },
    routeBadgeText: {
        fontSize: 12,
        fontFamily: 'Poppins_600SemiBold',
        color: '#F8FAFC',
    },
    routeTitle: {
        fontSize: 14,
        fontFamily: 'Poppins_500Medium',
        color: '#1F2937',
        marginBottom: 4,
    },
    endpointList: {
        marginBottom: 6,
        gap: 6,
    },
    endpointRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    endpointDot: {
        width: 8,
        height: 8,
        borderRadius: 6,
    },
    endpointDotStart: {
        backgroundColor: '#F43F5E',
    },
    endpointDotEnd: {
        backgroundColor: '#10B981',
    },
    endpointText: {
        fontSize: 13,
        fontFamily: 'Poppins_500Medium',
        color: '#1F2937',
        flex: 1,
    },
    endpointConnector: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginLeft: 3,
    },
    endpointLine: {
        width: 8,
        height: 14,
        borderLeftWidth: 2,
        borderLeftColor: '#F43F5E',
    },
    routeMeta: {
        fontSize: 12,
        fontFamily: 'Poppins_400Regular',
        color: '#6B7280',
        marginBottom: 4,
    },
    routeStops: {
        fontSize: 12,
        fontFamily: 'Poppins_400Regular',
        color: '#9CA3AF',
    },
    routeLoading: {
        marginTop: 8,
        alignItems: 'flex-start',
    },
    loadingContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 40,
    },
    loadingText: {
        marginTop: 16,
        fontSize: 16,
        fontFamily: 'Poppins_500Medium',
        color: '#6B7280',
    },
    errorContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 40,
    },
    errorText: {
        marginTop: 16,
        fontSize: 16,
        fontFamily: 'Poppins_500Medium',
        color: '#EF4444',
        textAlign: 'center',
    },
    emptyContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 40,
    },
    emptyText: {
        marginTop: 16,
        fontSize: 18,
        fontFamily: 'Poppins_600SemiBold',
        color: '#6B7280',
    },
    emptySubtext: {
        marginTop: 8,
        fontSize: 14,
        fontFamily: 'Poppins_400Regular',
        color: '#9CA3AF',
        textAlign: 'center',
        paddingHorizontal: 24,
    },
    retryButton: {
        marginTop: 16,
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
    },
    retryButtonPressed: {
        backgroundColor: '#E5E7EB',
    },
    retryButtonText: {
        fontSize: 14,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    pinStopBtn: {
        width: 40,
        height: 40,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FFFFFF',
        alignItems: 'center',
        justifyContent: 'center',
        marginLeft: 8,
    },
    pinStopBtnActive: {
        backgroundColor: '#FFE89A',
    },
    etaToolbar: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 10,
    },
    etaToolbarLabel: {
        fontSize: 12.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#4B5563',
    },
    refreshEtaBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
    },
    refreshEtaText: {
        fontSize: 12,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    routeBadgeGroup: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flexWrap: 'wrap',
        flex: 1,
    },
    routeHeaderActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    pinRouteBtn: {
        padding: 4,
    },
    liveEtaPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: '#ECFDF5',
        borderWidth: 1.5,
        borderColor: '#10B981',
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 999,
    },
    liveEtaDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
        backgroundColor: '#10B981',
    },
    liveEtaText: {
        fontSize: 11,
        fontFamily: 'Poppins_600SemiBold',
        color: '#065F46',
    },
});
