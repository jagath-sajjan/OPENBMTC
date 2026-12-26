import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

export type AppLang = 'en' | 'kn';

const LANG_STORAGE_KEY = 'openbmtc_lang_v1';

const STRINGS = {
    en: {
        tabHome: 'Home',
        tabMaps: 'Maps',
        tabSettings: 'Settings',
        subtitleApp: 'Bangalore Public Transport',
        searchStops: 'Search Stops',
        searchStopsSub: 'Find nearby bus stops',
        searchRoutes: 'Search Routes',
        searchRoutesSub: 'Find routes',
        liveTrack: 'Live Track',
        liveTrackSub: 'Active buses',
        planTrip: 'Plan Trip',
        planTripSub: 'Direct & 1-transfer',
        nearestStop: 'Nearest Bus Stop',
        nearestStopSub: 'Based on your location',
        nearestStopPerm: 'Location permission required',
        pinnedLive: 'Pinned & Live',
        routes: 'Routes',
        busStops: 'Bus Stops',
        service: 'Service',
        settingsTitle: 'Settings',
        settingsSub: 'Customize your experience',
        languageTitle: 'Language / ಭಾಷೆ',
        languageSub: 'English or ಕನ್ನಡ stop names',
        findStopsSub: 'Find bus stops',
        findRoutesSub: 'Find bus routes',
        stopDetailsTitle: 'Stop Details',
        stopDetailsSub: 'Routes passing through this stop',
        nearestTitle: 'Nearest Stops',
        nearestSub: 'Find stops around you',
        liveTrackTitle: 'Live Track',
        liveTrackPageSub: 'Track active buses in real time',
        planTripTitle: 'Plan Trip',
        planTripPageSub: 'Direct & 1-transfer BMTC buses',
        all: 'All',
        ordinary: 'Ordinary',
        vajra: 'Vajra',
        airport: 'Vayu Vajra',
        greetMorning: 'Morning — ready to head out?',
        greetMorningCollege: 'Ready for college?',
        greetAfternoon: 'Where are you headed?',
        greetEvening: "Let's get you home",
        greetNight: 'Getting home safe?',
        whereTo: 'Where to?',
        homeLabel: 'Home',
        collegeLabel: 'College',
        shareTrip: 'Share my trip',
        shareTripSub: "Let family know you're on the way",
        trackBtn: 'Track',
        nearestHere: 'Nearest stop',
        setHome: 'Set Home',
        setCollege: 'Set College',
        allowLocation: 'Allow location',
        editRoutine: 'Edit routine',
    },
    kn: {
        tabHome: 'ಹೋಮ್',
        tabMaps: 'ನಕ್ಷೆ',
        tabSettings: 'ಸೆಟ್ಟಿಂಗ್ಸ್',
        subtitleApp: 'ಬೆಂಗಳೂರು ಸಾರ್ವಜನಿಕ ಸಾರಿಗೆ',
        searchStops: 'ನಿಲ್ದಾಣ ಹುಡುಕಿ',
        searchStopsSub: 'ಹತ್ತಿರದ ಬಸ್ ನಿಲ್ದಾಣಗಳನ್ನು ಹುಡುಕಿ',
        searchRoutes: 'ಮಾರ್ಗ ಹುಡುಕಿ',
        searchRoutesSub: 'ಬಸ್ ಮಾರ್ಗಗಳು',
        liveTrack: 'ಲೈವ್ ಟ್ರ್ಯಾಕ್',
        liveTrackSub: 'ಸಕ್ರಿಯ ಬಸ್‌ಗಳು',
        planTrip: 'ಪ್ರಯಾಣ ಯೋಜಿಸಿ',
        planTripSub: 'ನೇರ ಮತ್ತು 1-ಬದಲಾವಣೆ',
        nearestStop: 'ಹತ್ತಿರದ ಬಸ್ ನಿಲ್ದಾಣ',
        nearestStopSub: 'ನಿಮ್ಮ ಸ್ಥಳದ ಆಧಾರದ ಮೇಲೆ',
        nearestStopPerm: 'ಸ್ಥಳ ಅನುಮತಿ ಅಗತ್ಯವಿದೆ',
        pinnedLive: 'ಪಿನ್ ಮಾಡಿದ & ಲೈವ್',
        routes: 'ಮಾರ್ಗಗಳು',
        busStops: 'ನಿಲ್ದಾಣಗಳು',
        service: 'ಸೇವೆ',
        settingsTitle: 'ಸೆಟ್ಟಿಂಗ್ಸ್',
        settingsSub: 'ನಿಮ್ಮ ಅನುಭವವನ್ನು ಹೊಂದಿಸಿ',
        languageTitle: 'ಭಾಷೆ / Language',
        languageSub: 'ಕನ್ನಡ ಅಥವಾ English ನಿಲ್ದಾಣದ ಹೆಸರುಗಳು',
        findStopsSub: 'ಬಸ್ ನಿಲ್ದಾಣಗಳನ್ನು ಹುಡುಕಿ',
        findRoutesSub: 'ಬಸ್ ಮಾರ್ಗಗಳನ್ನು ಹುಡುಕಿ',
        stopDetailsTitle: 'ನಿಲ್ದಾಣದ ವಿವರ',
        stopDetailsSub: 'ಈ ನಿಲ್ದಾಣದಿಂದ ಹೋಗುವ ಮಾರ್ಗಗಳು',
        nearestTitle: 'ಹತ್ತಿರದ ನಿಲ್ದಾಣಗಳು',
        nearestSub: 'ನಿಮ್ಮ ಸುತ್ತಮುತ್ತಲಿನ ನಿಲ್ದಾಣಗಳು',
        liveTrackTitle: 'ಲೈವ್ ಟ್ರ್ಯಾಕ್',
        liveTrackPageSub: 'ನೇರ ಸಮಯದಲ್ಲಿ ಸಕ್ರಿಯ ಬಸ್‌ಗಳನ್ನು ನೋಡಿ',
        planTripTitle: 'ಪ್ರಯಾಣ ಯೋಜಿಸಿ',
        planTripPageSub: 'ನೇರ ಮತ್ತು 1-ಬದಲಾವಣೆ BMTC ಬಸ್‌ಗಳು',
        all: 'ಎಲ್ಲಾ',
        ordinary: 'ಸಾಮಾನ್ಯ',
        vajra: 'ವಜ್ರ',
        airport: 'ವಾಯು ವಜ್ರ',
        greetMorning: 'ಶುಭೋದಯ — ಹೊರಡಲು ಸಿದ್ಧವೇ?',
        greetMorningCollege: 'ಕಾಲೇಜಿಗೆ ಹೊರಡುತ್ತಿದ್ದೀರಾ?',
        greetAfternoon: 'ಎಲ್ಲಿಗೆ ಹೋಗುತ್ತಿದ್ದೀರಿ?',
        greetEvening: 'ಮನೆಗೆ ಹೋಗೋಣ',
        greetNight: 'ಸುರಕ್ಷಿತವಾಗಿ ಮನೆ ಸೇರಿ',
        whereTo: 'ಎಲ್ಲಿಗೆ?',
        homeLabel: 'ಮನೆ',
        collegeLabel: 'ಕಾಲೇಜು',
        shareTrip: 'ಪ್ರಯಾಣ ಹಂಚಿಕೊಳ್ಳಿ',
        shareTripSub: 'ನೀವು ಬರುತ್ತಿದ್ದೀರಿ ಎಂದು ಮನೆಗೆ ತಿಳಿಸಿ',
        trackBtn: 'ಟ್ರ್ಯಾಕ್',
        nearestHere: 'ಹತ್ತಿರದ ನಿಲ್ದಾಣ',
        setHome: 'ಮನೆ ಹೊಂದಿಸಿ',
        setCollege: 'ಕಾಲೇಜು ಹೊಂದಿಸಿ',
        allowLocation: 'ಸ್ಥಳ ಅನುಮತಿ ನೀಡಿ',
        editRoutine: 'ರೂಟೀನ್ ಬದಲಿಸಿ',
    },
} as const;

export type StringKey = keyof typeof STRINGS.en;
export type FontWeight = 'regular' | 'medium' | 'semibold' | 'bold';

const FONT_MAP: Record<AppLang, Record<FontWeight, string>> = {
    en: {
        regular: 'Poppins_400Regular',
        medium: 'Poppins_500Medium',
        semibold: 'Poppins_600SemiBold',
        bold: 'Poppins_700Bold',
    },
    kn: {
        regular: 'NotoSansKannada_400Regular',
        medium: 'NotoSansKannada_500Medium',
        semibold: 'NotoSansKannada_600SemiBold',
        bold: 'NotoSansKannada_700Bold',
    },
};

export function hasKannada(text?: string | null): boolean {
    if (!text) return false;
    return /[\u0C80-\u0CFF]/.test(text);
}

export function fontForText(text: string | null | undefined, weight: FontWeight = 'regular'): string {
    return hasKannada(text) ? FONT_MAP.kn[weight] : FONT_MAP.en[weight];
}

interface LanguageContextValue {
    lang: AppLang;
    setLang: (next: AppLang) => void;
    toggleLang: () => void;
    t: (key: StringKey) => string;
    font: (weight?: FontWeight) => string;
    stopPrimaryName: (name: string, nameKn?: string | null) => string;
    stopSecondaryName: (name: string, nameKn?: string | null) => string | null;
}

const LanguageContext = createContext<LanguageContextValue>({
    lang: 'en',
    setLang: () => {},
    toggleLang: () => {},
    t: (key) => STRINGS.en[key],
    font: (weight = 'regular') => FONT_MAP.en[weight],
    stopPrimaryName: (name) => name,
    stopSecondaryName: (_name, nameKn) => nameKn || null,
});

export function LanguageProvider({ children }: { children: React.ReactNode }) {
    const [lang, setLangState] = useState<AppLang>('en');

    useEffect(() => {
        AsyncStorage.getItem(LANG_STORAGE_KEY)
            .then((saved) => {
                if (saved === 'kn' || saved === 'en') {
                    setLangState(saved);
                }
            })
            .catch(() => {});
    }, []);

    const setLang = useCallback((next: AppLang) => {
        setLangState(next);
        AsyncStorage.setItem(LANG_STORAGE_KEY, next).catch(() => {});
    }, []);

    const toggleLang = useCallback(() => {
        setLangState((prev) => {
            const next: AppLang = prev === 'en' ? 'kn' : 'en';
            AsyncStorage.setItem(LANG_STORAGE_KEY, next).catch(() => {});
            return next;
        });
    }, []);

    const t = useCallback((key: StringKey) => STRINGS[lang][key], [lang]);
    const font = useCallback((weight: FontWeight = 'regular') => FONT_MAP[lang][weight], [lang]);

    const stopPrimaryName = useCallback(
        (name: string, nameKn?: string | null) => {
            if (lang === 'kn' && nameKn && nameKn.trim()) return nameKn.trim();
            return name;
        },
        [lang]
    );

    const stopSecondaryName = useCallback(
        (name: string, nameKn?: string | null) => {
            if (lang === 'kn' && nameKn && nameKn.trim()) return name;
            return nameKn && nameKn.trim() ? nameKn.trim() : null;
        },
        [lang]
    );

    return (
        <LanguageContext.Provider
            value={{ lang, setLang, toggleLang, t, font, stopPrimaryName, stopSecondaryName }}
        >
            {children}
        </LanguageContext.Provider>
    );
}

export function useLanguage() {
    return useContext(LanguageContext);
}
