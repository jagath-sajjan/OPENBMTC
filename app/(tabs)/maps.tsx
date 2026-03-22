import { View, Text, StyleSheet, Platform, ActivityIndicator, Animated } from 'react-native';
import { SafeAreaView, Edge, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useEffect, useRef, useState } from 'react';
import { useBottomTabBarHeight } from '@react-navigation/bottom-tabs';
import { useNavigation } from 'expo-router';

// Only import WebView on native
let WebView: any = null;
if (Platform.OS !== 'web') {
    WebView = require('react-native-webview').WebView;
}

const TRANSIT_ROUTER_URL = 'https://transitrouter.pages.dev/#/blr/';

export default function MapsScreen() {
    const insets = useSafeAreaInsets();
    const tabBarHeight = useBottomTabBarHeight();
    const webViewRef = useRef<any>(null);
    const [currentUrl, setCurrentUrl] = useState(TRANSIT_ROUTER_URL);
    const [webViewKey, setWebViewKey] = useState(0);
    const [isLoading, setIsLoading] = useState(true);
    const navigation = useNavigation();
    const pulseAnim = useRef(new Animated.Value(0.3)).current;

    useEffect(() => {
        const unsubscribe = navigation.addListener('tabPress', () => {
            setCurrentUrl(TRANSIT_ROUTER_URL);
            setWebViewKey((prev) => prev + 1);
            setIsLoading(true);
        });

        return unsubscribe;
    }, [navigation]);

    // Pulse animation for skeleton
    useEffect(() => {
        if (!isLoading) return;
        const animation = Animated.loop(
            Animated.sequence([
                Animated.timing(pulseAnim, {
                    toValue: 0.7,
                    duration: 800,
                    useNativeDriver: true,
                }),
                Animated.timing(pulseAnim, {
                    toValue: 0.3,
                    duration: 800,
                    useNativeDriver: true,
                }),
            ])
        );
        animation.start();
        return () => animation.stop();
    }, [isLoading, pulseAnim]);

    const handleIframeLoad = () => {
        setIsLoading(false);
    };

    const renderSkeleton = () => (
        <View style={styles.skeletonContainer}>
            {/* Map skeleton area */}
            <View style={styles.skeletonMapArea}>
                <Animated.View style={[styles.skeletonBlock, styles.skeletonMapBlock, { opacity: pulseAnim }]} />
            </View>

            {/* Skeleton controls bar */}
            <View style={styles.skeletonControls}>
                <Animated.View style={[styles.skeletonBlock, styles.skeletonSearchBar, { opacity: pulseAnim }]} />
                <View style={styles.skeletonButtonRow}>
                    <Animated.View style={[styles.skeletonBlock, styles.skeletonButton, { opacity: pulseAnim }]} />
                    <Animated.View style={[styles.skeletonBlock, styles.skeletonButton, { opacity: pulseAnim }]} />
                    <Animated.View style={[styles.skeletonBlock, styles.skeletonButton, { opacity: pulseAnim }]} />
                </View>
            </View>

            {/* Loading indicator overlay */}
            <View style={styles.loadingOverlay}>
                <View style={styles.loadingCard}>
                    <ActivityIndicator size="large" color="#2D3748" />
                    <Text style={styles.loadingText}>Loading Transit Map...</Text>
                </View>
            </View>
        </View>
    );

    const renderMapContent = () => {
        if (Platform.OS === 'web') {
            return (
                <View style={{ flex: 1 }}>
                    {isLoading && renderSkeleton()}
                    <iframe
                        key={webViewKey}
                        src={currentUrl}
                        onLoad={handleIframeLoad}
                        style={{
                            width: '100%',
                            height: '100%',
                            border: 'none',
                            display: isLoading ? 'none' : 'block',
                        }}
                        title="Transit Map"
                        allow="geolocation"
                    />
                </View>
            );
        }

        return (
            <>
                {isLoading && renderSkeleton()}
                <WebView
                    key={webViewKey}
                    ref={webViewRef}
                    source={{ uri: currentUrl }}
                    originWhitelist={['*']}
                    javaScriptEnabled
                    domStorageEnabled
                    startInLoadingState={false}
                    setSupportMultipleWindows={false}
                    onLoadEnd={() => setIsLoading(false)}
                    onOpenWindow={(event: any) => {
                        const targetUrl = event.nativeEvent?.targetUrl;
                        if (targetUrl) {
                            setCurrentUrl(targetUrl);
                        }
                    }}
                    onShouldStartLoadWithRequest={(request: any) => {
                        if (request.url && request.url !== currentUrl) {
                            setCurrentUrl(request.url);
                        }
                        return true;
                    }}
                    style={[styles.webView, isLoading && { position: 'absolute', opacity: 0 }]}
                />
            </>
        );
    };

    return (
        <View style={styles.container}>
            <SafeAreaView edges={['top'] as Edge[]} style={styles.safeArea}>
                <View style={styles.content}>
                    <View style={[styles.webViewContainer, { marginBottom: tabBarHeight }]}>
                        {renderMapContent()}
                    </View>
                    <View
                        pointerEvents="none"
                        style={[styles.footer, { top: Math.max(insets.top + 8, 16) }]}
                    >
                        <Text style={styles.footerText}>maps by: transitrouter.pages.dev</Text>
                    </View>
                </View>
            </SafeAreaView>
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
    webViewContainer: {
        flex: 1,
    },
    webView: {
        flex: 1,
        backgroundColor: '#F7F4EF',
    },
    footer: {
        position: 'absolute',
        left: 0,
        right: 0,
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 6,
        backgroundColor: 'transparent',
    },
    footerText: {
        fontSize: 12,
        fontFamily: 'Poppins_400Regular',
        color: '#9CA3AF',
    },
    // Skeleton styles
    skeletonContainer: {
        ...StyleSheet.absoluteFillObject,
        backgroundColor: '#F7F4EF',
        zIndex: 10,
    },
    skeletonMapArea: {
        flex: 1,
        padding: 16,
    },
    skeletonBlock: {
        backgroundColor: '#E5E7EB',
        borderRadius: 12,
    },
    skeletonMapBlock: {
        flex: 1,
        borderRadius: 16,
        backgroundColor: '#E8E4DF',
    },
    skeletonControls: {
        padding: 16,
        gap: 12,
    },
    skeletonSearchBar: {
        height: 44,
        borderRadius: 12,
    },
    skeletonButtonRow: {
        flexDirection: 'row',
        gap: 12,
    },
    skeletonButton: {
        flex: 1,
        height: 36,
        borderRadius: 10,
    },
    loadingOverlay: {
        ...StyleSheet.absoluteFillObject,
        alignItems: 'center',
        justifyContent: 'center',
    },
    loadingCard: {
        backgroundColor: '#FAF8F5',
        borderRadius: 20,
        borderWidth: 2.5,
        borderColor: '#2D3748',
        paddingVertical: 28,
        paddingHorizontal: 36,
        alignItems: 'center',
        gap: 16,
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.1,
        shadowRadius: 24,
        elevation: 5,
    },
    loadingText: {
        fontSize: 15,
        fontFamily: 'Poppins_600SemiBold',
        color: '#2D3748',
        letterSpacing: -0.3,
    },
});
