import { View, Text, StyleSheet, Pressable, Modal, ScrollView, useWindowDimensions, ActivityIndicator, TouchableWithoutFeedback, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useState, useEffect } from 'react';
import { getRouteDetailsAPI, getLiveVehiclesAPI } from '../utils/api';
import type { RouteDetailsResult, LiveVehicle } from '../types/database';

// Only import BlurView on native
let BlurView: any = null;
if (Platform.OS !== 'web') {
    BlurView = require('expo-blur').BlurView;
}

interface RouteDetailsModalProps {
    visible: boolean;
    routeId: string;
    onClose: () => void;
}

export default function RouteDetailsModal({ visible, routeId, onClose }: RouteDetailsModalProps) {
    const { width } = useWindowDimensions();
    const [routeData, setRouteData] = useState<RouteDetailsResult | null>(null);
    const [directionIdx, setDirectionIdx] = useState(0);
    const [liveVehicles, setLiveVehicles] = useState<LiveVehicle[]>([]);
    const [loading, setLoading] = useState(false);
    const [loadingLive, setLoadingLive] = useState(false);

    useEffect(() => {
        if (!visible || !routeId) return;
        let cancelled = false;

        const loadRouteDetails = async () => {
            setLoading(true);
            setRouteData(null);
            setDirectionIdx(0);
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

    const loadRouteDetails = async () => {
        setLoading(true);
        setRouteData(null);
        setDirectionIdx(0);
        try {
            const data = await getRouteDetailsAPI(routeId);
            setRouteData(data);
        } catch (error) {
            console.error('Error loading route details:', error);
        } finally {
            setLoading(false);
        }
    };

    if (!visible) return null;

    const directions = routeData?.directions || [];
    const activeDirection = directions[directionIdx] || directions[0];
    const sortedStops = activeDirection?.stops || [];
    const stopCount = sortedStops.length;
    const firstStop = activeDirection?.first_stop || sortedStops[0]?.name || '';
    const lastStop = activeDirection?.last_stop || sortedStops[stopCount - 1]?.name || '';
    const isCircular = firstStop !== '' && firstStop === lastStop;
    const hasMultipleDirs = directions.length > 1;

    const modalContent = (
        <>
            {/* Header */}
            <View style={styles.header}>
                <View style={styles.routeBadge}>
                    <Text style={styles.routeBadgeText}>{routeId}</Text>
                </View>
                <Pressable
                    style={({ pressed }) => [
                        styles.closeButton,
                        pressed && styles.closeButtonPressed
                    ]}
                    onPress={onClose}
                >
                    <Ionicons name="close" size={24} color="#1F2937" />
                </Pressable>
            </View>

            {/* Loading State */}
            {loading && (
                <View style={styles.loadingContainer}>
                    <ActivityIndicator size="large" color="#1F2937" />
                    <Text style={styles.loadingText}>Loading route details...</Text>
                </View>
            )}

            {/* Content */}
            {!loading && activeDirection && sortedStops.length > 0 && (
                <>
                    {/* Route Title */}
                    <View style={styles.titleContainer}>
                        <Text style={styles.routeTitle}>
                            {firstStop} {isCircular ? '↻' : '→'} {lastStop}
                        </Text>
                        <View style={styles.statsContainer}>
                            <View style={styles.stat}>
                                <Ionicons name="location" size={14} color="#6B7280" />
                                <Text style={styles.statText}>{stopCount} STOPS</Text>
                            </View>
                            <View style={styles.statDivider} />
                            <View style={styles.stat}>
                                <Ionicons name="bus" size={14} color="#6B7280" />
                                <Text style={styles.statText}>
                                    {(activeDirection.service_type || 'Ordinary').toUpperCase()}
                                </Text>
                            </View>
                            <View style={styles.statDivider} />
                            <View style={styles.stat}>
                                <Ionicons name="radio" size={14} color={liveVehicles.length > 0 ? '#10B981' : '#6B7280'} />
                                <Text style={styles.statText}>
                                    {loadingLive && liveVehicles.length === 0
                                        ? 'CHECKING'
                                        : `${liveVehicles.length} LIVE`}
                                </Text>
                            </View>
                        </View>
                        {hasMultipleDirs && (
                            <View style={styles.fallbackNotice}>
                                <Pressable
                                    style={styles.retryButton}
                                    onPress={() => setDirectionIdx((prev) => (prev + 1) % directions.length)}
                                >
                                    <Text style={styles.retryButtonText}>
                                        Switch direction ({directionIdx + 1}/{directions.length})
                                    </Text>
                                </Pressable>
                            </View>
                        )}
                        {liveVehicles.length > 0 && (
                            <Text style={styles.fallbackText}>
                                {liveVehicles.slice(0, 3).map(v => `${v.vehicle_no}${v.next_stop_name ? ` → ${v.next_stop_name}` : ''}`).join(' • ')}
                            </Text>
                        )}
                    </View>

                    {/* Stops List - Scrollable */}
                    <ScrollView
                        style={styles.stopsContainer}
                        contentContainerStyle={styles.stopsContent}
                        showsVerticalScrollIndicator={true}
                        scrollEnabled={true}
                    >
                        <View style={styles.routeLine}>
                            {sortedStops.map((stop, index) => {
                                const isFirst = index === 0;
                                const isLast = index === stopCount - 1;
                                const stopName = stop.name || 'Unknown Stop';

                                return (
                                    <View key={`${stop.stop_id || stopName}-${index}`} style={styles.stopItemWrapper}>
                                        {!isLast && (
                                            <View style={styles.lineSegmentContainer}>
                                                <View style={styles.lineSegment} />
                                                <View style={styles.directionArrow}>
                                                    <Ionicons name="chevron-down" size={12} color="#F43F5E" />
                                                </View>
                                            </View>
                                        )}
                                        <View style={styles.stopItem}>
                                            <View style={styles.stopIconContainer}>
                                                <View style={[
                                                    styles.stopIcon,
                                                    (isFirst || isLast) && styles.stopIconLarge
                                                ]}>
                                                    <View style={styles.stopIconInner} />
                                                </View>
                                            </View>
                                            <Text style={[
                                                styles.stopName,
                                                (isFirst || isLast) && styles.stopNameBold
                                            ]}>
                                                {stopName}
                                            </Text>
                                        </View>
                                    </View>
                                );
                            })}
                        </View>
                    </ScrollView>
                </>
            )}

            {/* Error State */}
            {!loading && (!routeData || sortedStops.length === 0) && (
                <View style={styles.errorContainer}>
                    <Ionicons name="alert-circle" size={48} color="#EF4444" />
                    <Text style={styles.errorText}>Failed to load route details</Text>
                    <Pressable
                        style={({ pressed }) => [
                            styles.retryButton,
                            pressed && styles.retryButtonPressed
                        ]}
                        onPress={loadRouteDetails}
                    >
                        <Text style={styles.retryButtonText}>Retry</Text>
                    </Pressable>
                </View>
            )}
        </>
    );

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
                        <View style={styles.modal}>
                            {modalContent}
                        </View>
                    </View>
                </View>
            ) : BlurView ? (
                <BlurView intensity={20} style={styles.blurView}>
                    <View style={styles.modalContainer}>
                        <View style={styles.modal}>
                            {modalContent}
                        </View>
                    </View>
                </BlurView>
            ) : (
                <View style={[styles.blurView, { backgroundColor: 'rgba(0, 0, 0, 0.5)' }]}>
                    <View style={styles.modalContainer}>
                        <View style={styles.modal}>
                            {modalContent}
                        </View>
                    </View>
                </View>
            )}
        </Modal >
    );
}

const styles = StyleSheet.create({
    overlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
    },
    blurView: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
    },
    modalContainer: {
        width: '90%',
        maxWidth: 400,
    },
    modal: {
        backgroundColor: '#FAF8F5',
        borderRadius: 24,
        borderWidth: 3,
        borderColor: '#2D3748',
        overflow: 'hidden',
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
        padding: 16,
        borderBottomWidth: 2,
        borderBottomColor: '#E5E7EB',
    },
    routeTitle: {
        fontSize: 15,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
        marginBottom: 8,
        lineHeight: 22,
    },
    statsContainer: {
        flexDirection: 'row',
        alignItems: 'center',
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
    fallbackNotice: {
        marginTop: 8,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    fallbackText: {
        fontSize: 12,
        fontFamily: 'Poppins_500Medium',
        color: '#B45309',
    },
    statDivider: {
        width: 1,
        height: 12,
        backgroundColor: '#D1D5DB',
    },
    stopsContainer: {
        maxHeight: 350,
    },
    stopsContent: {
        padding: 16,
        paddingBottom: 8,
    },
    routeLine: {
        paddingHorizontal: 8,
    },
    stopItemWrapper: {
        position: 'relative',
    },
    lineSegmentContainer: {
        position: 'absolute',
        left: 20,
        top: 20,
        bottom: -4, // Extend slightly to connect to next
        width: 0,
        alignItems: 'center',
        zIndex: 1,
    },
    lineSegment: {
        width: 2,
        flex: 1,
        backgroundColor: '#F43F5E',
    },
    directionArrow: {
        position: 'absolute',
        top: '40%',
        backgroundColor: '#FAF8F5',
        borderRadius: 8,
        padding: 0,
    },
    stopItem: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 44, // Ensure enough height for line segment
        marginBottom: 0,
        position: 'relative',
        zIndex: 2,
    },
    stopIconContainer: {
        width: 40,
        alignItems: 'center',
        justifyContent: 'center',
    },
    stopIcon: {
        width: 14,
        height: 14,
        borderRadius: 7,
        backgroundColor: '#F43F5E',
        alignItems: 'center',
        justifyContent: 'center',
    },
    stopIconLarge: {
        width: 18,
        height: 18,
        borderRadius: 9,
    },
    stopIconInner: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: '#FAF8F5',
    },
    stopName: {
        flex: 1,
        fontSize: 14,
        fontFamily: 'Poppins_400Regular',
        color: '#1F2937',
        lineHeight: 20,
        paddingVertical: 12,
    },
    stopNameBold: {
        fontFamily: 'Poppins_600SemiBold',
        fontSize: 15,
        color: '#000000',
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
        color: '#FAF8F5',
    },
});
