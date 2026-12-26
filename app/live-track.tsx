import { useCallback, useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    FlatList,
    Platform,
    Pressable,
    StyleSheet,
    Text,
    TextInput,
    View,
    useWindowDimensions,
} from 'react-native';
import { SafeAreaView, type Edge, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter, useLocalSearchParams } from 'expo-router';
import { getLiveVehiclesAPI, searchRoutesAPI } from '../utils/api';
import type { LiveVehicle, Route } from '../types/database';
import RouteDetailsModal from '../components/RouteDetailsModal';
import { useLanguage } from '../utils/preferences';

const QUICK_ROUTES = ['KIA-8', 'KIA-7A', '500-D', 'V-335E', '335-E', '258-C'];
const REFRESH_INTERVAL_MS = 10000;

function formatAge(sec: number): string {
    if (sec < 60) return `${sec}s ago`;
    const mins = Math.floor(sec / 60);
    const rem = sec % 60;
    return `${mins}m ${rem}s ago`;
}

function formatEta(sec: number | null): string | null {
    if (sec === null || sec < 0) return null;
    if (sec < 60) return `${sec}s`;
    return `${Math.round(sec / 60)} min`;
}

export default function LiveTrackScreen() {
    const { width } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const { t, font, lang } = useLanguage();
    const params = useLocalSearchParams<{ routeId?: string }>();
    const initialRouteParam = typeof params.routeId === 'string' ? params.routeId.trim() : '';

    const [query, setQuery] = useState('');
    const [suggestions, setSuggestions] = useState<Route[]>([]);
    const [showSuggestions, setShowSuggestions] = useState(false);

    const [selectedRoute, setSelectedRoute] = useState<string | null>(null);
    const [vehicles, setVehicles] = useState<LiveVehicle[]>([]);
    const [fetchedAt, setFetchedAt] = useState<string | null>(null);
    const [loading, setLoading] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const [modalVisible, setModalVisible] = useState(false);
    const [highlightStop, setHighlightStop] = useState<string | undefined>(undefined);

    const searchReqIdRef = useRef(0);
    const liveReqIdRef = useRef(0);

    const isSmallPhone = width < 375;
    const isTablet = width >= 768;
    const isLargeTablet = width >= 1024;
    const horizontalPadding = isLargeTablet ? 48 : isTablet ? 32 : isSmallPhone ? 16 : 20;
    const titleSize = isTablet ? 44 : isSmallPhone ? 32 : 38;

    const loadLive = useCallback(async (routeId: string, silent: boolean = false) => {
        const reqId = ++liveReqIdRef.current;
        if (silent) {
            setRefreshing(true);
        } else {
            setLoading(true);
            setError(null);
        }

        try {
            const res = await getLiveVehiclesAPI(routeId, 300);
            if (reqId !== liveReqIdRef.current) return;
            setVehicles(res.vehicles || []);
            setFetchedAt(res.fetched_at);
            setError(null);
        } catch (err) {
            if (reqId !== liveReqIdRef.current) return;
            console.error('Error fetching live buses:', err);
            if (!silent) {
                setError('Failed to fetch live buses. Please try again.');
                setVehicles([]);
            }
        } finally {
            if (reqId === liveReqIdRef.current) {
                setLoading(false);
                setRefreshing(false);
            }
        }
    }, []);

    const selectRoute = useCallback(
        (routeId: string) => {
            const trimmed = routeId.trim().toUpperCase();
            if (!trimmed) return;
            setQuery(trimmed);
            setShowSuggestions(false);
            setSuggestions([]);
            setSelectedRoute(trimmed);
            setVehicles([]);
            void loadLive(trimmed, false);
        },
        [loadLive]
    );

    // Debounced route autocomplete
    useEffect(() => {
        const trimmed = query.trim();
        if (!showSuggestions || trimmed.length < 1) {
            setSuggestions([]);
            return;
        }

        const currentReqId = ++searchReqIdRef.current;
        const timer = setTimeout(() => {
            searchRoutesAPI(trimmed, 6)
                .then((res) => {
                    if (currentReqId === searchReqIdRef.current) {
                        setSuggestions(res.routes);
                    }
                })
                .catch(() => {
                    if (currentReqId === searchReqIdRef.current) {
                        setSuggestions([]);
                    }
                });
        }, 250);

        return () => clearTimeout(timer);
    }, [query, showSuggestions]);

    // Auto-refresh active route every 10s
    useEffect(() => {
        if (!selectedRoute) return;
        const interval = setInterval(() => {
            void loadLive(selectedRoute, true);
        }, REFRESH_INTERVAL_MS);
        return () => clearInterval(interval);
    }, [selectedRoute, loadLive]);

    // Auto-load route when navigated from a pinned route chip
    useEffect(() => {
        if (initialRouteParam && !selectedRoute) {
            selectRoute(initialRouteParam);
        }
    }, [initialRouteParam]);

    const openRouteModal = (stopName?: string | null) => {
        setHighlightStop(stopName || undefined);
        setModalVisible(true);
    };

    const renderVehicle = ({ item }: { item: LiveVehicle }) => {
        const etaLabel = formatEta(item.eta_seconds);
        return (
            <Pressable
                style={({ pressed }) => [
                    styles.vehicleCard,
                    pressed && styles.cardPressed,
                ]}
                onPress={() => openRouteModal(item.next_stop_name)}
            >
                <View style={styles.vehicleTopRow}>
                    <View style={styles.plateBadge}>
                        <Ionicons name="bus" size={14} color="#FAF8F5" />
                        <Text style={styles.plateText}>{item.vehicle_no}</Text>
                    </View>
                    <View
                        style={[
                            styles.statusBadge,
                            item.halted ? styles.statusHalted : styles.statusMoving,
                        ]}
                    >
                        <View
                            style={[
                                styles.statusDot,
                                { backgroundColor: item.halted ? '#D97706' : '#10B981' },
                            ]}
                        />
                        <Text
                            style={[
                                styles.statusText,
                                { color: item.halted ? '#92400E' : '#065F46' },
                            ]}
                        >
                            {item.halted ? 'Halted' : 'Moving'}
                        </Text>
                    </View>
                </View>

                <Text style={styles.vehicleRoute} numberOfLines={1}>
                    {item.route_full_name || item.route_name || selectedRoute}
                </Text>

                {item.next_stop_name && (
                    <View style={styles.nextStopRow}>
                        <Ionicons name="arrow-forward-circle" size={16} color="#F43F5E" />
                        <Text style={styles.nextStopText} numberOfLines={1}>
                            Next: {item.next_stop_name}
                        </Text>
                    </View>
                )}

                <View style={styles.vehicleMetaRow}>
                    <Text style={styles.vehicleMetaText}>
                        Updated {formatAge(item.age_seconds)}
                        {item.service_type ? ` • ${item.service_type}` : ''}
                        {etaLabel ? ` • ~${etaLabel}` : ''}
                    </Text>
                    <Ionicons name="chevron-forward" size={16} color="#9CA3AF" />
                </View>
            </Pressable>
        );
    };

    return (
        <View style={styles.container}>
            <View style={[styles.floatingShape, styles.shape1]} />
            <View style={[styles.floatingShape, styles.shape2]} />

            <SafeAreaView edges={['top'] as Edge[]} style={styles.safeArea}>
                <View style={styles.content}>
                    {/* Header */}
                    <View style={[styles.header, { paddingHorizontal: horizontalPadding }]}>
                        <View style={styles.headerTop}>
                            <Pressable
                                style={({ pressed }) => [
                                    styles.backButton,
                                    pressed && styles.buttonPressed,
                                ]}
                                onPress={() => router.back()}
                            >
                                <Ionicons name="arrow-back" size={24} color="#1F2937" />
                            </Pressable>
                            <Text style={[styles.title, { fontSize: titleSize, fontFamily: font('bold'), lineHeight: lang === 'kn' ? titleSize + 12 : undefined }]}>{t('liveTrackTitle')}</Text>
                        </View>
                        <Text style={[styles.subtitle, { fontFamily: font('regular') }]}>{t('liveTrackPageSub')}</Text>
                    </View>

                    {/* Search Bar */}
                    <View style={[styles.searchSection, { paddingHorizontal: horizontalPadding }]}>
                        <View style={styles.searchInputWrapper}>
                            <Ionicons name="radio" size={20} color="#6B7280" style={styles.searchIcon} />
                            <TextInput
                                style={styles.searchInput}
                                placeholder="Enter route (e.g. KIA-8, 500-D)"
                                placeholderTextColor="#9CA3AF"
                                value={query}
                                onChangeText={(text) => {
                                    setQuery(text);
                                    setShowSuggestions(true);
                                }}
                                onSubmitEditing={() => selectRoute(query)}
                                returnKeyType="search"
                                autoCapitalize="characters"
                                autoCorrect={false}
                            />
                            {query.length > 0 && (
                                <Pressable
                                    onPress={() => {
                                        setQuery('');
                                        setSuggestions([]);
                                        setShowSuggestions(false);
                                    }}
                                    style={styles.clearButton}
                                >
                                    <Ionicons name="close-circle" size={20} color="#9CA3AF" />
                                </Pressable>
                            )}
                        </View>

                        {/* Autocomplete list (normal flow — never overlays results) */}
                        {showSuggestions && suggestions.length > 0 && (
                            <View style={styles.suggestionsCard}>
                                {suggestions.map((route, idx) => (
                                    <Pressable
                                        key={`${route._id || route.name}-${idx}`}
                                        style={({ pressed }) => [
                                            styles.suggestionRow,
                                            idx === suggestions.length - 1 && styles.suggestionRowLast,
                                            pressed && styles.cardPressed,
                                        ]}
                                        onPress={() => selectRoute(route.name)}
                                    >
                                        <Text style={styles.suggestionRoute}>{route.name}</Text>
                                        <Text style={styles.suggestionSub} numberOfLines={1}>
                                            {route.full_name}
                                        </Text>
                                    </Pressable>
                                ))}
                            </View>
                        )}

                        {/* Quick-pick chips */}
                        <View style={styles.chipsRow}>
                            {QUICK_ROUTES.map((route) => {
                                const active = selectedRoute === route;
                                return (
                                    <Pressable
                                        key={route}
                                        style={({ pressed }) => [
                                            styles.chip,
                                            active && styles.chipActive,
                                            pressed && styles.buttonPressed,
                                        ]}
                                        onPress={() => selectRoute(route)}
                                    >
                                        <Text style={[styles.chipText, active && styles.chipTextActive]}>
                                            {route}
                                        </Text>
                                    </Pressable>
                                );
                            })}
                        </View>
                    </View>

                    {/* Body */}
                    <View style={[styles.body, { paddingHorizontal: horizontalPadding }]}>
                        {!selectedRoute && (
                            <View style={styles.emptyContainer}>
                                <Ionicons name="bus-outline" size={64} color="#D1D5DB" />
                                <Text style={styles.emptyText}>Pick a route to track</Text>
                                <Text style={styles.emptySubtext}>
                                    Tap a popular route above or search by number to see buses moving live.
                                </Text>
                            </View>
                        )}

                        {selectedRoute && (
                            <>
                                {/* Route status bar */}
                                <View style={styles.summaryRow}>
                                    <View style={styles.summaryLeft}>
                                        <View style={styles.activeRouteBadge}>
                                            <Text style={styles.activeRouteText}>{selectedRoute}</Text>
                                        </View>
                                        <Text style={styles.summaryCount}>
                                            {loading ? 'Checking…' : `${vehicles.length} live`}
                                        </Text>
                                    </View>

                                    <View style={styles.summaryActions}>
                                        <Pressable
                                            style={({ pressed }) => [
                                                styles.smallButton,
                                                pressed && styles.buttonPressed,
                                            ]}
                                            onPress={() => openRouteModal(null)}
                                        >
                                            <Ionicons name="git-branch-outline" size={14} color="#1F2937" />
                                            <Text style={styles.smallButtonText}>Stops</Text>
                                        </Pressable>

                                        <Pressable
                                            style={({ pressed }) => [
                                                styles.smallButton,
                                                pressed && styles.buttonPressed,
                                            ]}
                                            onPress={() => void loadLive(selectedRoute, true)}
                                            disabled={refreshing || loading}
                                        >
                                            <Ionicons name="refresh" size={14} color="#1F2937" />
                                            <Text style={styles.smallButtonText}>
                                                {refreshing ? '…' : 'Refresh'}
                                            </Text>
                                        </Pressable>
                                    </View>
                                </View>

                                {loading && (
                                    <View style={styles.loadingContainer}>
                                        <ActivityIndicator size="large" color="#1F2937" />
                                        <Text style={styles.loadingText}>Finding live buses…</Text>
                                    </View>
                                )}

                                {!loading && error && (
                                    <View style={styles.emptyContainer}>
                                        <Ionicons name="alert-circle" size={48} color="#EF4444" />
                                        <Text style={styles.errorText}>{error}</Text>
                                        <Pressable
                                            style={({ pressed }) => [
                                                styles.retryButton,
                                                pressed && styles.buttonPressed,
                                            ]}
                                            onPress={() => void loadLive(selectedRoute, false)}
                                        >
                                            <Text style={styles.retryButtonText}>Retry</Text>
                                        </Pressable>
                                    </View>
                                )}

                                {!loading && !error && vehicles.length === 0 && (
                                    <View style={styles.emptyContainer}>
                                        <Ionicons name="moon-outline" size={52} color="#9CA3AF" />
                                        <Text style={styles.emptyText}>No active buses right now</Text>
                                        <Text style={styles.emptySubtext}>
                                            No buses on {selectedRoute} reported GPS positions in the last 5 minutes.
                                        </Text>
                                        <Pressable
                                            style={({ pressed }) => [
                                                styles.retryButton,
                                                pressed && styles.buttonPressed,
                                            ]}
                                            onPress={() => openRouteModal(null)}
                                        >
                                            <Text style={styles.retryButtonText}>View route stops</Text>
                                        </Pressable>
                                    </View>
                                )}

                                {!loading && !error && vehicles.length > 0 && (
                                    <FlatList
                                        data={vehicles}
                                        keyExtractor={(item) => item.vehicle_no}
                                        renderItem={renderVehicle}
                                        showsVerticalScrollIndicator={false}
                                        ListFooterComponent={
                                            fetchedAt ? (
                                                <Text style={styles.autoRefreshNote}>
                                                    Auto-refreshes every 10s • Tap a bus to see its next stop on the route
                                                </Text>
                                            ) : null
                                        }
                                        contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}
                                    />
                                )}
                            </>
                        )}
                    </View>
                </View>
            </SafeAreaView>

            {selectedRoute && (
                <RouteDetailsModal
                    visible={modalVisible}
                    routeId={selectedRoute}
                    highlightStopName={highlightStop}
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
        backgroundColor: '#FFA89A',
        top: '12%',
        right: -80,
    },
    shape2: {
        width: 160,
        height: 160,
        backgroundColor: '#A8E5BC',
        bottom: '28%',
        left: -60,
    },
    header: {
        paddingTop: 16,
        paddingBottom: 16,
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
    searchSection: {
        gap: 10,
        marginBottom: 16,
    },
    searchInputWrapper: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#FAF8F5',
        borderRadius: 16,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        paddingHorizontal: 14,
        height: 54,
        gap: 10,
        overflow: 'hidden',
    },
    searchIcon: {
        flexShrink: 0,
    },
    searchInput: {
        flex: 1,
        minWidth: 0,
        height: '100%',
        fontSize: 15,
        color: '#1F2937',
        fontFamily: 'Poppins_500Medium',
        ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null),
    },
    clearButton: {
        width: 28,
        height: 28,
        flexShrink: 0,
        alignItems: 'center',
        justifyContent: 'center',
    },
    suggestionsCard: {
        backgroundColor: '#FAF8F5',
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#2D3748',
        overflow: 'hidden',
    },
    suggestionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        paddingHorizontal: 14,
        paddingVertical: 11,
        borderBottomWidth: 1,
        borderBottomColor: '#E5E7EB',
    },
    suggestionRowLast: {
        borderBottomWidth: 0,
    },
    suggestionRoute: {
        fontSize: 14,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
        minWidth: 64,
    },
    suggestionSub: {
        flex: 1,
        fontSize: 12.5,
        fontFamily: 'Poppins_400Regular',
        color: '#6B7280',
    },
    chipsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        paddingVertical: 2,
    },
    chip: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
    },
    chipActive: {
        backgroundColor: '#FFA89A',
    },
    chipText: {
        fontSize: 12.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    chipTextActive: {
        color: '#1F2937',
    },
    body: {
        flex: 1,
    },
    summaryRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        marginBottom: 12,
    },
    summaryLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    activeRouteBadge: {
        backgroundColor: '#A8E5BC',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 8,
        borderWidth: 2,
        borderColor: '#2D3748',
    },
    activeRouteText: {
        fontSize: 13,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },
    summaryCount: {
        fontSize: 13,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    summaryActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    smallButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
    },
    smallButtonText: {
        fontSize: 12,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    vehicleCard: {
        backgroundColor: '#FAF8F5',
        borderRadius: 16,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        padding: 14,
        marginBottom: 12,
        gap: 6,
    },
    vehicleTopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    plateBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: '#2D3748',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 8,
    },
    plateText: {
        fontSize: 12.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#FAF8F5',
        letterSpacing: 0.4,
    },
    statusBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: 999,
        borderWidth: 1.5,
    },
    statusMoving: {
        backgroundColor: '#D1FAE5',
        borderColor: '#10B981',
    },
    statusHalted: {
        backgroundColor: '#FEF3C7',
        borderColor: '#F59E0B',
    },
    statusDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    statusText: {
        fontSize: 11,
        fontFamily: 'Poppins_600SemiBold',
    },
    vehicleRoute: {
        fontSize: 13.5,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    nextStopRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    nextStopText: {
        flex: 1,
        fontSize: 13,
        fontFamily: 'Poppins_500Medium',
        color: '#374151',
    },
    vehicleMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 2,
    },
    vehicleMetaText: {
        fontSize: 11.5,
        fontFamily: 'Poppins_400Regular',
        color: '#6B7280',
    },
    autoRefreshNote: {
        fontSize: 11.5,
        fontFamily: 'Poppins_400Regular',
        color: '#9CA3AF',
        textAlign: 'center',
        paddingTop: 4,
    },
    loadingContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 48,
    },
    loadingText: {
        marginTop: 14,
        fontSize: 15,
        fontFamily: 'Poppins_500Medium',
        color: '#6B7280',
    },
    emptyContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingTop: 48,
        paddingHorizontal: 24,
    },
    emptyText: {
        marginTop: 14,
        fontSize: 18,
        fontFamily: 'Poppins_600SemiBold',
        color: '#6B7280',
        textAlign: 'center',
    },
    emptySubtext: {
        marginTop: 8,
        fontSize: 13.5,
        fontFamily: 'Poppins_400Regular',
        color: '#9CA3AF',
        textAlign: 'center',
        lineHeight: 20,
    },
    errorText: {
        marginTop: 14,
        marginBottom: 16,
        fontSize: 15,
        fontFamily: 'Poppins_500Medium',
        color: '#EF4444',
        textAlign: 'center',
    },
    retryButton: {
        marginTop: 16,
        paddingHorizontal: 18,
        paddingVertical: 10,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
    },
    retryButtonText: {
        fontSize: 14,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    cardPressed: {
        backgroundColor: '#E5E7EB',
    },
    buttonPressed: {
        opacity: 0.85,
        transform: [{ scale: 0.98 }],
    },
});
