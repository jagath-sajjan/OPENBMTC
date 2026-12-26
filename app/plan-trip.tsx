import { useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
    useWindowDimensions,
} from 'react-native';
import { SafeAreaView, type Edge, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import * as Location from 'expo-location';
import {
    findRoutesBetweenStopsAPI,
    getLiveEtaAPI,
    getNearbyStopsAPI,
    searchStopsAPI,
} from '../utils/api';
import type { BetweenStopsResponse, LiveEta, RouteLeg, Stop } from '../types/database';
import RouteDetailsModal from '../components/RouteDetailsModal';
import { useLanguage, fontForText } from '../utils/preferences';

const SAMPLE_TRIPS = [
    { from: 'Kempegowda Bus Station(Majestic/KBS)', to: 'Kempegowda International Airport', label: 'Majestic → Airport' },
    { from: 'Central Silk Board', to: 'Hebbala', label: 'Silk Board → Hebbala' },
    { from: 'Indiranagar', to: 'Kempegowda Bus Station(Majestic/KBS)', label: 'Indiranagar → Majestic' },
];

export default function PlanTripScreen() {
    const { width } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const router = useRouter();
    const params = useLocalSearchParams<{ to?: string; from?: string }>();

    const [fromQuery, setFromQuery] = useState('');
    const [toQuery, setToQuery] = useState('');
    const prefillAppliedRef = useRef(false);

    useEffect(() => {
        if (prefillAppliedRef.current) return;
        const paramTo = typeof params.to === 'string' ? params.to.trim() : '';
        const paramFrom = typeof params.from === 'string' ? params.from.trim() : '';
        if (paramTo || paramFrom) {
            prefillAppliedRef.current = true;
            if (paramFrom) setFromQuery(paramFrom);
            if (paramTo) setToQuery(paramTo);
        }
    }, [params.to, params.from]);
    const [activeField, setActiveField] = useState<'from' | 'to' | null>(null);
    const [suggestions, setSuggestions] = useState<Stop[]>([]);
    const [locating, setLocating] = useState(false);

    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [result, setResult] = useState<BetweenStopsResponse | null>(null);
    const [legEtas, setLegEtas] = useState<Record<string, LiveEta>>({});
    const [serviceFilter, setServiceFilter] = useState<'ALL' | 'Ordinary' | 'Vajra' | 'Vayu Vajra'>('ALL');
    const { t, font, lang } = useLanguage();

    const [modalRouteId, setModalRouteId] = useState<string | null>(null);
    const [modalHighlight, setModalHighlight] = useState<string | undefined>(undefined);
    const [modalVisible, setModalVisible] = useState(false);

    const searchReqIdRef = useRef(0);

    const isSmallPhone = width < 375;
    const isTablet = width >= 768;
    const isLargeTablet = width >= 1024;
    const horizontalPadding = isLargeTablet ? 48 : isTablet ? 32 : isSmallPhone ? 16 : 20;
    const titleSize = isTablet ? 44 : isSmallPhone ? 32 : 38;

    useEffect(() => {
        if (!activeField) {
            setSuggestions([]);
            return;
        }
        const q = (activeField === 'from' ? fromQuery : toQuery).trim();
        if (q.length < 1) {
            setSuggestions([]);
            return;
        }
        const reqId = ++searchReqIdRef.current;
        const timer = setTimeout(() => {
            searchStopsAPI(q, 6)
                .then((res) => {
                    if (reqId === searchReqIdRef.current) setSuggestions(res.stops);
                })
                .catch(() => {
                    if (reqId === searchReqIdRef.current) setSuggestions([]);
                });
        }, 220);
        return () => clearTimeout(timer);
    }, [activeField, fromQuery, toQuery]);

    const runSearch = async (fromName: string, toName: string) => {
        const cleanFrom = fromName.trim();
        const cleanTo = toName.trim();
        if (!cleanFrom || !cleanTo) {
            setError('Enter both origin and destination stops');
            return;
        }

        setActiveField(null);
        setSuggestions([]);
        setLoading(true);
        setError(null);
        setResult(null);
        setLegEtas({});

        try {
            const res = await findRoutesBetweenStopsAPI(cleanFrom, cleanTo, 20);
            setResult(res);
            setFromQuery(res.from.name);
            setToQuery(res.to.name);

            // Fetch live ETAs for top 6 direct routes
            const top = res.direct.slice(0, 6);
            if (top.length > 0) {
                const etaEntries = await Promise.all(
                    top.map(async (leg) => {
                        if (!leg.from_stop_id) return null;
                        try {
                            const etaRes = await getLiveEtaAPI(leg.from_stop_id, leg.route);
                            return etaRes.arrivals?.[0] ? ([leg.route, etaRes.arrivals[0]] as const) : null;
                        } catch {
                            return null;
                        }
                    })
                );
                const map: Record<string, LiveEta> = {};
                etaEntries.forEach((entry) => {
                    if (entry) map[entry[0]] = entry[1];
                });
                setLegEtas(map);
            }
        } catch (err: any) {
            setError(
                err?.response?.data?.error ||
                    err?.message ||
                    'Could not find routes between those stops'
            );
        } finally {
            setLoading(false);
        }
    };

    const handleUseMyLocation = async () => {
        setLocating(true);
        try {
            const { status } = await Location.requestForegroundPermissionsAsync();
            if (status !== 'granted') {
                setError('Location permission required for nearest stop');
                return;
            }
            const pos = await Location.getCurrentPositionAsync({
                accuracy: Location.Accuracy.Balanced,
            });
            const nearby = await getNearbyStopsAPI(pos.coords.latitude, pos.coords.longitude, 1500, 1, true);
            if (nearby.stops[0]) {
                setFromQuery(nearby.stops[0].name);
                setActiveField(null);
                setSuggestions([]);
            } else {
                setError('No stops found near your location');
            }
        } catch {
            setError('Failed to fetch your current location');
        } finally {
            setLocating(false);
        }
    };

    const handleSwap = () => {
        setFromQuery(toQuery);
        setToQuery(fromQuery);
        setActiveField(null);
        setSuggestions([]);
    };

    const openRoute = (leg: RouteLeg) => {
        setModalRouteId(leg.route);
        setModalHighlight(leg.from_stop);
        setModalVisible(true);
    };

    const renderLegCard = (leg: RouteLeg) => {
        const eta = legEtas[leg.route];
        return (
            <Pressable
                key={`${leg.chalo_route_id}-${leg.route}`}
                style={({ pressed }) => [styles.routeCard, pressed && styles.pressedCard]}
                onPress={() => openRoute(leg)}
            >
                <View style={styles.routeTopRow}>
                    <View style={styles.badgeGroup}>
                        <View style={styles.routeBadge}>
                            <Ionicons name="bus" size={13} color="#FAF8F5" />
                            <Text style={styles.routeBadgeText}>{leg.route}</Text>
                        </View>
                        {eta && (
                            <View style={styles.liveEtaPill}>
                                <View style={styles.liveDot} />
                                <Text style={styles.liveEtaText}>
                                    {eta.eta_minutes <= 0 ? 'Arriving' : `${eta.eta_minutes} min`}
                                </Text>
                            </View>
                        )}
                    </View>
                    <Text style={styles.stopsCountText}>{leg.stops_between} stops</Text>
                </View>

                <Text style={styles.legSub} numberOfLines={1}>
                    {leg.from_stop} → {leg.to_stop}
                </Text>
                <Text style={styles.legMeta} numberOfLines={1}>
                    {leg.service_type}
                    {leg.last_stop ? ` • towards ${leg.last_stop}` : ''}
                </Text>
            </Pressable>
        );
    };

    return (
        <View style={styles.container}>
            <View style={[styles.floatingShape, styles.shape1]} />
            <View style={[styles.floatingShape, styles.shape2]} />

            <SafeAreaView edges={['top'] as Edge[]} style={styles.safeArea}>
                <ScrollView
                    style={styles.scroll}
                    contentContainerStyle={[
                        styles.scrollContent,
                        { paddingHorizontal: horizontalPadding, paddingBottom: insets.bottom + 32 },
                    ]}
                    keyboardShouldPersistTaps="handled"
                    showsVerticalScrollIndicator={false}
                >
                    {/* Header */}
                    <View style={styles.header}>
                        <View style={styles.headerTop}>
                            <Pressable
                                style={({ pressed }) => [styles.backButton, pressed && styles.pressedOpacity]}
                                onPress={() => router.back()}
                            >
                                <Ionicons name="arrow-back" size={24} color="#1F2937" />
                            </Pressable>
                            <Text style={[styles.title, { fontSize: titleSize, fontFamily: font('bold'), lineHeight: lang === 'kn' ? titleSize + 12 : undefined }]}>{t('planTripTitle')}</Text>
                        </View>
                        <Text style={[styles.subtitle, { fontFamily: font('regular') }]}>{t('planTripPageSub')}</Text>
                    </View>

                    {/* From / To Inputs */}
                    <View style={styles.formCard}>
                        <View style={styles.inputRow}>
                            <View style={[styles.dot, { backgroundColor: '#10B981' }]} />
                            <TextInput
                                style={styles.input}
                                placeholder="From stop…"
                                placeholderTextColor="#9CA3AF"
                                value={fromQuery}
                                onFocus={() => setActiveField('from')}
                                onChangeText={(t) => {
                                    setFromQuery(t);
                                    setActiveField('from');
                                }}
                                autoCapitalize="none"
                                autoCorrect={false}
                            />
                            {fromQuery.length > 0 && (
                                <Pressable style={styles.clearBtn} onPress={() => setFromQuery('')}>
                                    <Ionicons name="close-circle" size={18} color="#9CA3AF" />
                                </Pressable>
                            )}
                            <Pressable
                                style={styles.locateBtn}
                                onPress={() => void handleUseMyLocation()}
                                accessibilityLabel="Use current location"
                            >
                                {locating ? (
                                    <ActivityIndicator size="small" color="#2D3748" />
                                ) : (
                                    <Ionicons name="locate" size={16} color="#1F2937" />
                                )}
                            </Pressable>
                        </View>

                        <View style={styles.dividerRow}>
                            <View style={styles.dividerLine} />
                            <Pressable style={styles.swapBtn} onPress={handleSwap} accessibilityLabel="Swap stops">
                                <Ionicons name="swap-vertical" size={16} color="#1F2937" />
                            </Pressable>
                        </View>

                        <View style={styles.inputRow}>
                            <View style={[styles.dot, { backgroundColor: '#F43F5E' }]} />
                            <TextInput
                                style={styles.input}
                                placeholder="To stop…"
                                placeholderTextColor="#9CA3AF"
                                value={toQuery}
                                onFocus={() => setActiveField('to')}
                                onChangeText={(t) => {
                                    setToQuery(t);
                                    setActiveField('to');
                                }}
                                onSubmitEditing={() => void runSearch(fromQuery, toQuery)}
                                returnKeyType="search"
                                autoCapitalize="none"
                                autoCorrect={false}
                            />
                            {toQuery.length > 0 && (
                                <Pressable style={styles.clearBtn} onPress={() => setToQuery('')}>
                                    <Ionicons name="close-circle" size={18} color="#9CA3AF" />
                                </Pressable>
                            )}
                        </View>

                        {activeField && suggestions.length > 0 && (
                            <View style={styles.suggestionsList}>
                                {suggestions.map((s, idx) => (
                                    <Pressable
                                        key={`${s._id || s.name}-${idx}`}
                                        style={({ pressed }) => [
                                            styles.suggestionRow,
                                            idx === suggestions.length - 1 && { borderBottomWidth: 0 },
                                            pressed && styles.pressedCard,
                                        ]}
                                        onPress={() => {
                                            if (activeField === 'from') setFromQuery(s.name);
                                            else setToQuery(s.name);
                                            setActiveField(null);
                                            setSuggestions([]);
                                        }}
                                    >
                                        <Ionicons name="location-outline" size={15} color="#6B7280" />
                                        <View style={{ flex: 1, minWidth: 0 }}>
                                            <Text style={styles.suggestionTitle} numberOfLines={1}>
                                                {s.name}
                                            </Text>
                                            {s.name_kn ? (
                                                <Text style={[styles.suggestionSub, { fontFamily: fontForText(s.name_kn, 'regular') }]} numberOfLines={1}>
                                                    {s.name_kn}
                                                </Text>
                                            ) : null}
                                        </View>
                                    </Pressable>
                                ))}
                            </View>
                        )}

                        <Pressable
                            style={({ pressed }) => [styles.searchBtn, pressed && styles.pressedOpacity]}
                            onPress={() => void runSearch(fromQuery, toQuery)}
                            disabled={loading}
                        >
                            <Ionicons name="search" size={18} color="#FAF8F5" />
                            <Text style={styles.searchBtnText}>
                                {loading ? 'Finding routes…' : 'Find Buses'}
                            </Text>
                        </Pressable>
                    </View>

                    {/* Quick sample trips */}
                    {!result && !loading && (
                        <View style={styles.samplesWrap}>
                            <Text style={styles.sectionTitle}>Try a trip</Text>
                            <View style={styles.samplesRow}>
                                {SAMPLE_TRIPS.map((t) => (
                                    <Pressable
                                        key={t.label}
                                        style={({ pressed }) => [styles.sampleChip, pressed && styles.pressedOpacity]}
                                        onPress={() => {
                                            setFromQuery(t.from);
                                            setToQuery(t.to);
                                            void runSearch(t.from, t.to);
                                        }}
                                    >
                                        <Text style={styles.sampleChipText}>{t.label}</Text>
                                    </Pressable>
                                ))}
                            </View>
                        </View>
                    )}

                    {/* Error */}
                    {error && (
                        <View style={styles.errorCard}>
                            <Ionicons name="alert-circle" size={20} color="#EF4444" />
                            <Text style={styles.errorText}>{error}</Text>
                        </View>
                    )}

                    {/* Loading */}
                    {loading && (
                        <View style={styles.loadingBox}>
                            <ActivityIndicator size="large" color="#2D3748" />
                            <Text style={styles.loadingText}>Searching BMTC network…</Text>
                        </View>
                    )}

                    {/* Results */}
                    {!loading && result && (() => {
                        const filteredDirect = serviceFilter === 'ALL'
                            ? result.direct
                            : result.direct.filter((leg) => {
                                if (serviceFilter === 'Vajra') return /vajra/i.test(leg.service_type) && !/vayu/i.test(leg.service_type);
                                if (serviceFilter === 'Vayu Vajra') return /vayu/i.test(leg.service_type) || leg.is_airport;
                                return /ordinary/i.test(leg.service_type);
                            });

                        return (
                        <View style={styles.resultsSection}>
                            {result.direct.length > 0 && (
                                <View style={styles.filterRow}>
                                    {(['ALL', 'Ordinary', 'Vajra', 'Vayu Vajra'] as const).map((opt) => {
                                        const active = serviceFilter === opt;
                                        const label =
                                            opt === 'ALL'
                                                ? t('all')
                                                : opt === 'Ordinary'
                                                    ? t('ordinary')
                                                    : opt === 'Vajra'
                                                        ? t('vajra')
                                                        : t('airport');
                                        return (
                                            <Pressable
                                                key={opt}
                                                style={[styles.filterChip, active && styles.filterChipActive]}
                                                onPress={() => setServiceFilter(opt)}
                                            >
                                                <Text style={[styles.filterChipText, { fontFamily: font('semibold') }]}>{label}</Text>
                                            </Pressable>
                                        );
                                    })}
                                </View>
                            )}

                            <View style={styles.sectionHeader}>
                                <Text style={styles.sectionTitle}>
                                    Direct buses ({filteredDirect.length})
                                </Text>
                            </View>

                            {filteredDirect.length > 0 ? (
                                filteredDirect.map(renderLegCard)
                            ) : (
                                <View style={styles.emptyCard}>
                                    <Text style={styles.emptyText}>No direct bus matches this filter.</Text>
                                </View>
                            )}

                            {result.transfers.length > 0 && (
                                <>
                                    <View style={[styles.sectionHeader, { marginTop: 12 }]}>
                                        <Text style={styles.sectionTitle}>
                                            1-Transfer options ({result.transfers.length})
                                        </Text>
                                    </View>

                                    {result.transfers.map((tr) => (
                                        <View key={tr.via_stop} style={styles.transferCard}>
                                            <View style={styles.transferHeader}>
                                                <Text style={styles.transferVia} numberOfLines={1}>
                                                    Via {tr.via_stop}
                                                </Text>
                                                <Text style={styles.stopsCountText}>{tr.total_stops} stops</Text>
                                            </View>
                                            <View style={styles.transferLegs}>
                                                <Pressable
                                                    style={styles.transferLegBtn}
                                                    onPress={() => openRoute(tr.leg1)}
                                                >
                                                    <Text style={styles.transferLegBadge}>{tr.leg1.route}</Text>
                                                    <Text style={styles.transferLegMeta}>
                                                        {tr.leg1.stops_between} stops
                                                    </Text>
                                                </Pressable>
                                                <Ionicons name="arrow-forward" size={14} color="#6B7280" />
                                                <Pressable
                                                    style={styles.transferLegBtn}
                                                    onPress={() => openRoute(tr.leg2)}
                                                >
                                                    <Text style={styles.transferLegBadge}>{tr.leg2.route}</Text>
                                                    <Text style={styles.transferLegMeta}>
                                                        {tr.leg2.stops_between} stops
                                                    </Text>
                                                </Pressable>
                                            </View>
                                        </View>
                                    ))}
                                </>
                            )}
                        </View>
                        );
                    })()}
                </ScrollView>
            </SafeAreaView>

            {modalRouteId && (
                <RouteDetailsModal
                    visible={modalVisible}
                    routeId={modalRouteId}
                    highlightStopName={modalHighlight}
                    onClose={() => setModalVisible(false)}
                />
            )}
        </View>
    );
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: '#F7F4EF' },
    safeArea: { flex: 1 },
    scroll: { flex: 1 },
    scrollContent: { flexGrow: 1 },
    floatingShape: { position: 'absolute', borderRadius: 100, opacity: 0.04 },
    shape1: { width: 200, height: 200, backgroundColor: '#FFE89A', top: '8%', right: -70 },
    shape2: { width: 160, height: 160, backgroundColor: '#A8E5BC', bottom: '20%', left: -60 },
    header: { paddingTop: 16, paddingBottom: 18 },
    headerTop: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 4 },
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
    title: { color: '#1F2937', fontFamily: 'Poppins_700Bold', letterSpacing: -0.8 },
    subtitle: { fontSize: 13, color: '#6B7280', fontFamily: 'Poppins_400Regular', marginLeft: 52 },
    formCard: {
        backgroundColor: '#FAF8F5',
        borderRadius: 20,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        padding: 14,
        gap: 10,
    },
    inputRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: '#FFFFFF',
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
        paddingHorizontal: 12,
        height: 48,
        gap: 8,
        overflow: 'hidden',
    },
    dot: { width: 10, height: 10, borderRadius: 5, flexShrink: 0 },
    input: {
        flex: 1,
        minWidth: 0,
        height: '100%',
        fontSize: 14,
        fontFamily: 'Poppins_500Medium',
        color: '#1F2937',
        ...(Platform.OS === 'web' ? ({ outlineStyle: 'none', outlineWidth: 0 } as any) : null),
    },
    clearBtn: { width: 24, height: 24, flexShrink: 0, alignItems: 'center', justifyContent: 'center' },
    locateBtn: {
        width: 30,
        height: 30,
        borderRadius: 8,
        borderWidth: 1.5,
        borderColor: '#2D3748',
        backgroundColor: '#F7F4EF',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
    },
    dividerRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginVertical: -4 },
    dividerLine: { flex: 1, height: 1.5, backgroundColor: '#E5E7EB' },
    swapBtn: {
        width: 30,
        height: 30,
        borderRadius: 15,
        borderWidth: 1.5,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        alignItems: 'center',
        justifyContent: 'center',
    },
    suggestionsList: {
        borderRadius: 12,
        borderWidth: 1.5,
        borderColor: '#2D3748',
        backgroundColor: '#FFFFFF',
        overflow: 'hidden',
    },
    suggestionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderBottomWidth: 1,
        borderBottomColor: '#E5E7EB',
    },
    suggestionTitle: { fontSize: 13.5, fontFamily: 'Poppins_600SemiBold', color: '#1F2937' },
    suggestionSub: { fontSize: 11.5, fontFamily: 'Poppins_400Regular', color: '#6B7280' },
    searchBtn: {
        height: 48,
        borderRadius: 12,
        backgroundColor: '#2D3748',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        marginTop: 4,
    },
    searchBtnText: { fontSize: 14.5, fontFamily: 'Poppins_600SemiBold', color: '#FAF8F5' },
    samplesWrap: { marginTop: 20, gap: 10 },
    samplesRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    sampleChip: {
        paddingHorizontal: 12,
        paddingVertical: 7,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
    },
    sampleChipText: { fontSize: 12.5, fontFamily: 'Poppins_600SemiBold', color: '#1F2937' },
    errorCard: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 16,
        padding: 12,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#EF4444',
        backgroundColor: '#FEF2F2',
    },
    errorText: { flex: 1, fontSize: 13, fontFamily: 'Poppins_500Medium', color: '#991B1B' },
    loadingBox: { alignItems: 'center', justifyContent: 'center', paddingTop: 40, gap: 12 },
    loadingText: { fontSize: 14, fontFamily: 'Poppins_500Medium', color: '#6B7280' },
    resultsSection: { marginTop: 20, gap: 10 },
    sectionHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    sectionTitle: { fontSize: 15, fontFamily: 'Poppins_700Bold', color: '#1F2937' },
    routeCard: {
        backgroundColor: '#FAF8F5',
        borderRadius: 16,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        padding: 14,
        gap: 5,
    },
    routeTopRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    badgeGroup: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    routeBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: '#F43F5E',
        paddingHorizontal: 10,
        paddingVertical: 4,
        borderRadius: 8,
    },
    routeBadgeText: { fontSize: 12.5, fontFamily: 'Poppins_700Bold', color: '#FAF8F5' },
    liveEtaPill: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: '#ECFDF5',
        borderWidth: 1.5,
        borderColor: '#10B981',
        paddingHorizontal: 8,
        paddingVertical: 2,
        borderRadius: 999,
    },
    liveDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: '#10B981' },
    liveEtaText: { fontSize: 11, fontFamily: 'Poppins_600SemiBold', color: '#065F46' },
    stopsCountText: { fontSize: 12, fontFamily: 'Poppins_600SemiBold', color: '#4B5563' },
    legSub: { fontSize: 13.5, fontFamily: 'Poppins_600SemiBold', color: '#1F2937' },
    legMeta: { fontSize: 12, fontFamily: 'Poppins_400Regular', color: '#6B7280' },
    emptyCard: {
        backgroundColor: '#FAF8F5',
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#2D3748',
        padding: 14,
    },
    emptyText: { fontSize: 13, fontFamily: 'Poppins_500Medium', color: '#6B7280', textAlign: 'center' },
    transferCard: {
        backgroundColor: '#FAF8F5',
        borderRadius: 16,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        padding: 14,
        gap: 10,
    },
    transferHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8 },
    transferVia: { flex: 1, fontSize: 13.5, fontFamily: 'Poppins_600SemiBold', color: '#1F2937' },
    transferLegs: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
    transferLegBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 10,
        borderWidth: 1.5,
        borderColor: '#2D3748',
        backgroundColor: '#FFFFFF',
    },
    transferLegBadge: { fontSize: 12.5, fontFamily: 'Poppins_700Bold', color: '#1F2937' },
    transferLegMeta: { fontSize: 11.5, fontFamily: 'Poppins_400Regular', color: '#6B7280' },
    pressedCard: { backgroundColor: '#E5E7EB' },
    pressedOpacity: { opacity: 0.85 },
    filterRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 4 },
    filterChip: {
        paddingHorizontal: 11,
        paddingVertical: 5,
        borderRadius: 9,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
    },
    filterChipActive: { backgroundColor: '#FFE89A' },
    filterChipText: { fontSize: 12, fontFamily: 'Poppins_600SemiBold', color: '#1F2937' },
});
