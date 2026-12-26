import { useContext, useEffect } from 'react';
import { Tabs } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
    BottomTabBarHeightCallbackContext,
    type BottomTabBarProps,
} from '@react-navigation/bottom-tabs';
import { useLanguage } from '../../utils/preferences';

export const LAPTOP_BREAKPOINT = 900;

export function getLeftRailWidth(width: number): number {
    if (width < LAPTOP_BREAKPOINT) return 0;
    return width >= 1280 ? 104 : 88;
}

const NAV_ICONS: Record<
    string,
    { active: keyof typeof Ionicons.glyphMap; inactive: keyof typeof Ionicons.glyphMap }
> = {
    index: { active: 'home', inactive: 'home-outline' },
    maps: { active: 'map', inactive: 'map-outline' },
    settings: { active: 'settings', inactive: 'settings-outline' },
};

function AdaptiveTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
    const { width } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const { font, lang } = useLanguage();
    const isLaptop = width >= LAPTOP_BREAKPOINT;
    const isKn = lang === 'kn';
    const setTabBarHeight = useContext(BottomTabBarHeightCallbackContext);

    const bottomPad = Math.max(insets.bottom, 10);
    const phoneBarHeight = (isKn ? 74 : 68) + bottomPad;

    useEffect(() => {
        if (!setTabBarHeight) return;
        setTabBarHeight(isLaptop ? 0 : phoneBarHeight);
    }, [isLaptop, phoneBarHeight, setTabBarHeight]);

    const handlePress = (route: (typeof state.routes)[number], isFocused: boolean) => {
        const event = navigation.emit({
            type: 'tabPress',
            target: route.key,
            canPreventDefault: true,
        });
        if (!isFocused && !event.defaultPrevented) {
            navigation.navigate(route.name, route.params);
        }
    };

    if (isLaptop) {
        const railWidth = getLeftRailWidth(width);
        return (
            <View
                style={[
                    styles.rail,
                    { width: railWidth, paddingTop: Math.max(insets.top, 20) },
                ]}
                accessibilityRole="tablist"
            >
                <View style={styles.railItems}>
                    {state.routes.map((route, index) => {
                        const { options } = descriptors[route.key];
                        const isFocused = state.index === index;
                        const label =
                            typeof options.tabBarLabel === 'string'
                                ? options.tabBarLabel
                                : options.title ?? route.name;
                        const icons = NAV_ICONS[route.name] || {
                            active: 'ellipse',
                            inactive: 'ellipse-outline',
                        };

                        return (
                            <Pressable
                                key={route.key}
                                accessibilityRole="tab"
                                accessibilityState={{ selected: isFocused }}
                                accessibilityLabel={label}
                                onPress={() => handlePress(route, isFocused)}
                                style={({ hovered, pressed }: any) => [
                                    styles.railItem,
                                    hovered && !isFocused && styles.navHover,
                                    pressed && styles.navPressed,
                                ]}
                            >
                                <View
                                    style={[
                                        styles.iconPill,
                                        isFocused && styles.iconPillActive,
                                    ]}
                                >
                                    <Ionicons
                                        name={isFocused ? icons.active : icons.inactive}
                                        size={22}
                                        color={isFocused ? '#1F2937' : '#525C6B'}
                                    />
                                </View>
                                <Text
                                    style={[
                                        styles.label,
                                        {
                                            fontFamily: font(isFocused ? 'bold' : 'semibold'),
                                            color: isFocused ? '#1F2937' : '#525C6B',
                                            lineHeight: isKn ? 18 : 15,
                                        },
                                    ]}
                                    numberOfLines={1}
                                >
                                    {label}
                                </Text>
                            </Pressable>
                        );
                    })}
                </View>
            </View>
        );
    }

    return (
        <View
            style={[
                styles.bottomBar,
                {
                    height: phoneBarHeight,
                    paddingBottom: bottomPad,
                },
            ]}
            onLayout={(e) => setTabBarHeight?.(e.nativeEvent.layout.height)}
            accessibilityRole="tablist"
        >
            {state.routes.map((route, index) => {
                const { options } = descriptors[route.key];
                const isFocused = state.index === index;
                const label =
                    typeof options.tabBarLabel === 'string'
                        ? options.tabBarLabel
                        : options.title ?? route.name;
                const icons = NAV_ICONS[route.name] || {
                    active: 'ellipse',
                    inactive: 'ellipse-outline',
                };

                return (
                    <Pressable
                        key={route.key}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: isFocused }}
                        accessibilityLabel={label}
                        onPress={() => handlePress(route, isFocused)}
                        style={({ hovered, pressed }: any) => [
                            styles.bottomItem,
                            hovered && !isFocused && styles.navHover,
                            pressed && styles.navPressed,
                        ]}
                    >
                        <View style={[styles.iconPill, isFocused && styles.iconPillActive]}>
                            <Ionicons
                                name={isFocused ? icons.active : icons.inactive}
                                size={22}
                                color={isFocused ? '#1F2937' : '#525C6B'}
                            />
                        </View>
                        <Text
                            style={[
                                styles.label,
                                {
                                    fontFamily: font(isFocused ? 'bold' : 'semibold'),
                                    color: isFocused ? '#1F2937' : '#525C6B',
                                    lineHeight: isKn ? 20 : 16,
                                },
                            ]}
                            numberOfLines={1}
                        >
                            {label}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

export default function TabLayout() {
    const { width } = useWindowDimensions();
    const { t } = useLanguage();
    const railWidth = getLeftRailWidth(width);

    return (
        <Tabs
            tabBar={(props) => <AdaptiveTabBar {...props} />}
            screenOptions={{
                headerShown: false,
                sceneStyle: {
                    paddingLeft: railWidth,
                    paddingRight: 0,
                    backgroundColor: '#F7F4EF',
                },
            }}
        >
            <Tabs.Screen name="index" options={{ title: t('tabHome') }} />
            <Tabs.Screen name="maps" options={{ title: t('tabMaps') }} />
            <Tabs.Screen name="settings" options={{ title: t('tabSettings') }} />
        </Tabs>
    );
}

const styles = StyleSheet.create({
    bottomBar: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-around',
        backgroundColor: '#FAF8F5',
        borderTopWidth: 2,
        borderTopColor: '#2D3748',
        paddingTop: 8,
        paddingHorizontal: 8,
    },
    bottomItem: {
        flex: 1,
        minHeight: 50,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 3,
        borderRadius: 12,
    },
    rail: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        backgroundColor: '#FAF8F5',
        borderRightWidth: 2,
        borderRightColor: '#2D3748',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 6,
    },
    railItems: {
        width: '100%',
        gap: 14,
        alignItems: 'center',
    },
    railItem: {
        width: 72,
        minHeight: 64,
        alignItems: 'center',
        justifyContent: 'center',
        gap: 4,
        borderRadius: 14,
        paddingVertical: 6,
    },
    iconPill: {
        width: 48,
        height: 30,
        borderRadius: 15,
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconPillActive: {
        backgroundColor: '#A8E5BC',
        borderWidth: 2,
        borderColor: '#2D3748',
    },
    label: {
        fontSize: 12,
    },
    navHover: {
        backgroundColor: '#EFECE6',
    },
    navPressed: {
        opacity: 0.8,
    },
});
