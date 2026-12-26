import { useEffect, useRef, useState } from 'react';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    View,
    useWindowDimensions,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getStopByName, searchStopsAPI } from '../utils/api';
import { removeRoutine, saveRoutine, type RoutinePlace } from '../utils/storage';
import { parseHHMM, parseTimeList } from '../utils/routine';
import { useLanguage, fontForText } from '../utils/preferences';
import type { Stop } from '../types/database';

interface RoutineSetupModalProps {
    visible: boolean;
    initialLabel?: 'home' | 'college';
    existing: {
        home?: RoutinePlace;
        college?: RoutinePlace;
    };
    onClose: () => void;
    onSaved: () => void;
}

export default function RoutineSetupModal({
    visible,
    initialLabel = 'home',
    existing,
    onClose,
    onSaved,
}: RoutineSetupModalProps) {
    const { height } = useWindowDimensions();
    const { font, lang } = useLanguage();

    const [label, setLabel] = useState<'home' | 'college'>(initialLabel);
    const [stopQuery, setStopQuery] = useState('');
    const [selectedStop, setSelectedStop] = useState<{
        id: string;
        name: string;
        nameKn?: string | null;
    } | null>(null);
    const [stopRoutes, setStopRoutes] = useState<string[]>([]);
    const [suggestions, setSuggestions] = useState<Stop[]>([]);
    const [searching, setSearching] = useState(false);

    const [routeId, setRouteId] = useState('');
    const [destination, setDestination] = useState('');
    const [walkMinutes, setWalkMinutes] = useState(5);
    const [scheduledInput, setScheduledInput] = useState('');
    const [lastBusInput, setLastBusInput] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);

    const reqIdRef = useRef(0);

    const hydrateForLabel = (target: 'home' | 'college') => {
        const entry = existing[target];
        setLabel(target);
        setError(null);
        setSuggestions([]);
        setStopRoutes([]);

        if (entry) {
            setSelectedStop({
                id: entry.stopId,
                name: entry.stopName,
                nameKn: entry.stopNameKn,
            });
            setStopQuery(entry.stopName);
            setRouteId(entry.routeId);
            setDestination(entry.destination);
            setWalkMinutes(entry.walkMinutes || 5);
            setScheduledInput((entry.scheduledTimes || []).join(', '));
            setLastBusInput(entry.lastBusTime || '');
            getStopByName(entry.stopName)
                .then((st) => {
                    if (st?.route_list?.length) {
                        setStopRoutes(st.route_list.slice(0, 12));
                    }
                })
                .catch(() => {});
        } else {
            setSelectedStop(null);
            setStopQuery('');
            setRouteId('');
            setDestination(target === 'home' ? 'Home' : 'College');
            setWalkMinutes(5);
            setScheduledInput('');
            setLastBusInput('');
        }
    };

    useEffect(() => {
        if (visible) {
            hydrateForLabel(initialLabel);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visible, initialLabel]);

    useEffect(() => {
        if (!visible) return;
        const trimmed = stopQuery.trim();
        if (selectedStop && trimmed === selectedStop.name) {
            setSuggestions([]);
            setSearching(false);
            return;
        }
        if (trimmed.length < 2) {
            setSuggestions([]);
            setSearching(false);
            return;
        }

        const reqId = ++reqIdRef.current;
        setSearching(true);
        const timer = setTimeout(() => {
            searchStopsAPI(trimmed, 6)
                .then((res) => {
                    if (reqId === reqIdRef.current) setSuggestions(res.stops);
                })
                .catch(() => {
                    if (reqId === reqIdRef.current) setSuggestions([]);
                })
                .finally(() => {
                    if (reqId === reqIdRef.current) setSearching(false);
                });
        }, 220);
        return () => clearTimeout(timer);
    }, [stopQuery, selectedStop, visible]);

    const handlePickStop = (stop: Stop) => {
        const primaryId = stop.chalo_stop_id || stop.stop_ids?.[0] || stop.id;
        setSelectedStop({
            id: primaryId,
            name: stop.name,
            nameKn: stop.name_kn ?? null,
        });
        setStopQuery(stop.name);
        setSuggestions([]);
        setError(null);
        getStopByName(stop.name)
            .then((full) => {
                if (full?.route_list?.length) {
                    setStopRoutes(full.route_list.slice(0, 12));
                    if (!routeId) {
                        setRouteId(full.route_list[0]);
                    }
                }
            })
            .catch(() => {});
    };

    const handleSave = async () => {
        if (!selectedStop) {
            setError('Choose your boarding stop from the search list.');
            return;
        }
        const cleanRoute = routeId.trim().toUpperCase();
        if (!cleanRoute) {
            setError('Pick or type your usual bus number.');
            return;
        }
        const cleanLastBus = lastBusInput.trim();
        if (cleanLastBus && parseHHMM(cleanLastBus) === null) {
            setError('Use 24-hour time like 22:45 for last bus.');
            return;
        }
        const scheduledTimes = parseTimeList(scheduledInput);
        if (scheduledInput.trim() && scheduledTimes.length === 0) {
            setError('Use 24-hour times like 08:30, 18:15.');
            return;
        }

        setSaving(true);
        setError(null);
        try {
            await saveRoutine({
                label,
                stopId: selectedStop.id,
                stopName: selectedStop.name,
                stopNameKn: selectedStop.nameKn ?? null,
                routeId: cleanRoute,
                destination: destination.trim() || (label === 'home' ? 'Home' : 'College'),
                walkMinutes,
                scheduledTimes,
                lastBusTime: cleanLastBus ? parseTimeList(cleanLastBus)[0] : undefined,
            });
            onSaved();
            onClose();
        } catch {
            setError('Could not save right now. Please try again.');
        } finally {
            setSaving(false);
        }
    };

    const handleRemove = async () => {
        setSaving(true);
        try {
            await removeRoutine(label);
            onSaved();
            onClose();
        } finally {
            setSaving(false);
        }
    };

    const webNoOutline =
        Platform.OS === 'web' ? ({ outlineStyle: 'none' } as any) : undefined;

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent
            onRequestClose={onClose}
        >
            <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                style={styles.backdrop}
            >
                <Pressable style={styles.backdropTap} onPress={onClose} />
                <View style={[styles.sheet, { maxHeight: Math.round(height * 0.88) }]}>
                    {/* Header */}
                    <View style={styles.header}>
                        <Text style={[styles.title, { fontFamily: font('bold') }]}>
                            {lang === 'kn' ? 'ನಿಮ್ಮ ರೂಟೀನ್' : 'Your routine'}
                        </Text>
                        <Pressable
                            style={styles.closeBtn}
                            onPress={onClose}
                            accessibilityRole="button"
                            accessibilityLabel="Close routine setup"
                        >
                            <Ionicons name="close" size={22} color="#1F2937" />
                        </Pressable>
                    </View>

                    {/* Home / College toggle */}
                    <View style={styles.tabRow}>
                        <Pressable
                            style={[
                                styles.tabBtn,
                                label === 'home' && styles.tabBtnHomeActive,
                            ]}
                            onPress={() => hydrateForLabel('home')}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: label === 'home' }}
                        >
                            <Ionicons name="home-outline" size={16} color="#1F2937" />
                            <Text style={[styles.tabText, { fontFamily: font('semibold') }]}>
                                {lang === 'kn' ? 'ಮನೆ' : 'Home'}
                            </Text>
                        </Pressable>
                        <Pressable
                            style={[
                                styles.tabBtn,
                                label === 'college' && styles.tabBtnCollegeActive,
                            ]}
                            onPress={() => hydrateForLabel('college')}
                            accessibilityRole="tab"
                            accessibilityState={{ selected: label === 'college' }}
                        >
                            <Ionicons name="school-outline" size={16} color="#1F2937" />
                            <Text style={[styles.tabText, { fontFamily: font('semibold') }]}>
                                {lang === 'kn' ? 'ಕಾಲೇಜು' : 'College'}
                            </Text>
                        </Pressable>
                    </View>

                    <ScrollView
                        style={styles.scroll}
                        contentContainerStyle={styles.scrollContent}
                        keyboardShouldPersistTaps="handled"
                        showsVerticalScrollIndicator={false}
                    >
                        <Text style={styles.fieldLabel}>
                            {label === 'home'
                                ? 'Where do you board to head home?'
                                : 'Where do you board to head to college?'}
                        </Text>
                        <View style={styles.inputBox}>
                            <Ionicons name="search" size={18} color="#4B5563" />
                            <TextInput
                                style={[styles.input, webNoOutline]}
                                value={stopQuery}
                                onChangeText={(val) => {
                                    setStopQuery(val);
                                    if (selectedStop && val !== selectedStop.name) {
                                        setSelectedStop(null);
                                        setStopRoutes([]);
                                    }
                                }}
                                placeholder="Search boarding stop (e.g. Silk Board)"
                                placeholderTextColor="#525C6B"
                                autoCapitalize="words"
                            />
                            {searching && <ActivityIndicator size="small" color="#1F2937" />}
                            {stopQuery.length > 0 && !searching && (
                                <Pressable
                                    style={styles.clearTap}
                                    onPress={() => {
                                        setStopQuery('');
                                        setSelectedStop(null);
                                        setStopRoutes([]);
                                        setSuggestions([]);
                                    }}
                                    accessibilityLabel="Clear stop search"
                                >
                                    <Ionicons name="close-circle" size={18} color="#4B5563" />
                                </Pressable>
                            )}
                        </View>

                        {suggestions.length > 0 && (
                            <View style={styles.suggestionsBox}>
                                {suggestions.map((s) => (
                                    <Pressable
                                        key={`${s.id}-${s.name}`}
                                        style={({ pressed }) => [
                                            styles.suggestionRow,
                                            pressed && styles.pressed,
                                        ]}
                                        onPress={() => handlePickStop(s)}
                                    >
                                        <Ionicons name="location-outline" size={16} color="#1F2937" />
                                        <View style={styles.suggestionCopy}>
                                            <Text
                                                style={[
                                                    styles.suggestionName,
                                                    { fontFamily: fontForText(s.name, 'semibold') },
                                                ]}
                                                numberOfLines={1}
                                            >
                                                {s.name}
                                            </Text>
                                            {s.route_count > 0 && (
                                                <Text style={styles.suggestionMeta}>
                                                    {s.route_count} routes
                                                </Text>
                                            )}
                                        </View>
                                    </Pressable>
                                ))}
                            </View>
                        )}

                        <Text style={styles.fieldLabel}>Usual bus number</Text>
                        <View style={styles.inputBox}>
                            <Ionicons name="bus-outline" size={18} color="#4B5563" />
                            <TextInput
                                style={[styles.input, webNoOutline]}
                                value={routeId}
                                onChangeText={setRouteId}
                                placeholder="e.g. 500-D, KIA-8, 335-E"
                                placeholderTextColor="#525C6B"
                                autoCapitalize="characters"
                            />
                        </View>

                        {stopRoutes.length > 0 && (
                            <View style={styles.chipsWrap}>
                                {stopRoutes.map((r) => {
                                    const active = routeId.trim().toUpperCase() === r.toUpperCase();
                                    return (
                                        <Pressable
                                            key={r}
                                            style={[
                                                styles.routeChip,
                                                active && styles.routeChipActive,
                                            ]}
                                            onPress={() => setRouteId(r)}
                                        >
                                            <Text style={styles.routeChipText}>{r}</Text>
                                        </Pressable>
                                    );
                                })}
                            </View>
                        )}

                        <Text style={styles.fieldLabel}>Destination name</Text>
                        <View style={styles.inputBox}>
                            <Ionicons name="flag-outline" size={18} color="#4B5563" />
                            <TextInput
                                style={[styles.input, webNoOutline]}
                                value={destination}
                                onChangeText={setDestination}
                                placeholder={label === 'home' ? 'Home (Indiranagar)' : 'College'}
                                placeholderTextColor="#525C6B"
                            />
                        </View>

                        <View style={styles.walkRow}>
                            <View style={styles.walkCopy}>
                                <Text style={styles.fieldLabelInline}>Walk to stop</Text>
                                <Text style={styles.fieldHint}>Used for “leave in X min”</Text>
                            </View>
                            <View style={styles.stepper}>
                                <Pressable
                                    style={styles.stepBtn}
                                    onPress={() => setWalkMinutes((m) => Math.max(1, m - 1))}
                                    accessibilityLabel="Decrease walk minutes"
                                >
                                    <Ionicons name="remove" size={20} color="#1F2937" />
                                </Pressable>
                                <Text style={styles.stepVal}>{walkMinutes} min</Text>
                                <Pressable
                                    style={styles.stepBtn}
                                    onPress={() => setWalkMinutes((m) => Math.min(30, m + 1))}
                                    accessibilityLabel="Increase walk minutes"
                                >
                                    <Ionicons name="add" size={20} color="#1F2937" />
                                </Pressable>
                            </View>
                        </View>

                        <Text style={styles.fieldLabel}>Usual timetable times (optional)</Text>
                        <View style={styles.inputBox}>
                            <Ionicons name="time-outline" size={18} color="#4B5563" />
                            <TextInput
                                style={[styles.input, webNoOutline]}
                                value={scheduledInput}
                                onChangeText={setScheduledInput}
                                placeholder="08:30, 18:15, 19:00"
                                placeholderTextColor="#525C6B"
                            />
                        </View>
                        <Text style={styles.fieldHint}>
                            Shown as “scheduled” only when live GPS isn&apos;t available.
                        </Text>

                        <Text style={styles.fieldLabel}>Last bus time (optional)</Text>
                        <View style={styles.inputBox}>
                            <Ionicons name="moon-outline" size={18} color="#4B5563" />
                            <TextInput
                                style={[styles.input, webNoOutline]}
                                value={lastBusInput}
                                onChangeText={setLastBusInput}
                                placeholder="22:45"
                                placeholderTextColor="#525C6B"
                            />
                        </View>
                        <Text style={styles.fieldHint}>
                            Shows a gentle reminder near the end of the night.
                        </Text>

                        {error && (
                            <View style={styles.errorBox}>
                                <Text style={styles.errorText}>{error}</Text>
                            </View>
                        )}

                        <View style={styles.actions}>
                            <Pressable
                                style={({ pressed }) => [
                                    styles.saveBtn,
                                    pressed && styles.pressed,
                                ]}
                                onPress={handleSave}
                                disabled={saving}
                            >
                                {saving ? (
                                    <ActivityIndicator size="small" color="#1F2937" />
                                ) : (
                                    <Text style={styles.saveBtnText}>
                                        Save {label === 'home' ? 'Home' : 'College'}
                                    </Text>
                                )}
                            </Pressable>
                            {existing[label] && (
                                <Pressable
                                    style={({ pressed }) => [
                                        styles.removeBtn,
                                        pressed && styles.pressed,
                                    ]}
                                    onPress={handleRemove}
                                    disabled={saving}
                                >
                                    <Text style={styles.removeBtnText}>Remove</Text>
                                </Pressable>
                            )}
                        </View>
                    </ScrollView>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
}

const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(31, 41, 55, 0.45)',
        justifyContent: 'flex-end',
    },
    backdropTap: {
        flex: 1,
    },
    sheet: {
        backgroundColor: '#F7F4EF',
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        borderTopWidth: 2,
        borderLeftWidth: 2,
        borderRightWidth: 2,
        borderColor: '#2D3748',
        paddingHorizontal: 18,
        paddingTop: 16,
        paddingBottom: Platform.OS === 'ios' ? 30 : 20,
        maxWidth: 480,
        width: '100%',
        alignSelf: 'center',
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 12,
    },
    title: {
        fontSize: 22,
        color: '#1F2937',
        fontFamily: 'Poppins_700Bold',
    },
    closeBtn: {
        width: 44,
        height: 44,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        alignItems: 'center',
        justifyContent: 'center',
    },
    tabRow: {
        flexDirection: 'row',
        gap: 10,
        marginBottom: 14,
    },
    tabBtn: {
        flex: 1,
        minHeight: 44,
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    tabBtnHomeActive: {
        backgroundColor: '#A8E5BC',
    },
    tabBtnCollegeActive: {
        backgroundColor: '#FFE89A',
    },
    tabText: {
        fontSize: 14,
        color: '#1F2937',
        fontFamily: 'Poppins_600SemiBold',
    },
    scroll: {
        flexShrink: 1,
    },
    scrollContent: {
        paddingBottom: 16,
    },
    fieldLabel: {
        fontSize: 13,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
        marginTop: 12,
        marginBottom: 6,
    },
    fieldLabelInline: {
        fontSize: 13,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    fieldHint: {
        fontSize: 12,
        fontFamily: 'Poppins_400Regular',
        color: '#4B5563',
        marginTop: 4,
    },
    inputBox: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        minHeight: 48,
        backgroundColor: '#FAF8F5',
        borderWidth: 2,
        borderColor: '#2D3748',
        borderRadius: 14,
        paddingHorizontal: 12,
        overflow: 'hidden',
    },
    input: {
        flex: 1,
        minWidth: 0,
        fontSize: 14,
        fontFamily: 'Poppins_500Medium',
        color: '#1F2937',
        paddingVertical: 10,
    },
    clearTap: {
        width: 44,
        height: 44,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: -8,
        flexShrink: 0,
    },
    suggestionsBox: {
        marginTop: 6,
        borderWidth: 2,
        borderColor: '#2D3748',
        borderRadius: 14,
        backgroundColor: '#FAF8F5',
        overflow: 'hidden',
    },
    suggestionRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        minHeight: 46,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: '#E5E0D8',
    },
    suggestionCopy: {
        flex: 1,
        minWidth: 0,
    },
    suggestionName: {
        fontSize: 13.5,
        color: '#1F2937',
    },
    suggestionMeta: {
        fontSize: 11.5,
        fontFamily: 'Poppins_400Regular',
        color: '#4B5563',
    },
    chipsWrap: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
        marginTop: 8,
    },
    routeChip: {
        minHeight: 44,
        paddingHorizontal: 12,
        borderRadius: 10,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        justifyContent: 'center',
    },
    routeChipActive: {
        backgroundColor: '#FFA776',
    },
    routeChipText: {
        fontSize: 13,
        fontFamily: 'Poppins_600SemiBold',
        color: '#1F2937',
    },
    walkRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 14,
        gap: 12,
    },
    walkCopy: {
        flex: 1,
    },
    stepper: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    stepBtn: {
        width: 44,
        height: 44,
        borderRadius: 12,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        alignItems: 'center',
        justifyContent: 'center',
    },
    stepVal: {
        minWidth: 54,
        textAlign: 'center',
        fontSize: 14,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },
    errorBox: {
        marginTop: 12,
        backgroundColor: '#FEE2E2',
        borderWidth: 2,
        borderColor: '#7F1D1D',
        borderRadius: 12,
        paddingHorizontal: 12,
        paddingVertical: 10,
    },
    errorText: {
        fontSize: 13,
        fontFamily: 'Poppins_500Medium',
        color: '#7F1D1D',
    },
    actions: {
        marginTop: 18,
        gap: 10,
    },
    saveBtn: {
        minHeight: 48,
        borderRadius: 16,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#A8E5BC',
        alignItems: 'center',
        justifyContent: 'center',
    },
    saveBtnText: {
        fontSize: 15,
        fontFamily: 'Poppins_700Bold',
        color: '#1F2937',
    },
    removeBtn: {
        minHeight: 44,
        borderRadius: 14,
        borderWidth: 2,
        borderColor: '#2D3748',
        backgroundColor: '#FAF8F5',
        alignItems: 'center',
        justifyContent: 'center',
    },
    removeBtnText: {
        fontSize: 14,
        fontFamily: 'Poppins_600SemiBold',
        color: '#7F1D1D',
    },
    pressed: {
        opacity: 0.85,
    },
});
