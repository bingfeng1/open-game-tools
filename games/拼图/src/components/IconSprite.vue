<template>
    <svg class="svg-defs" aria-hidden="true">
                <symbol id="i-arrow-right" viewBox="0 0 24 24">
                    <path d="M4 12h15" />
                    <path d="m13 6 6 6-6 6" />
                </symbol>
                <symbol id="i-arrow-left" viewBox="0 0 24 24">
                    <path d="M20 12H5" />
                    <path d="m11 18-6-6 6-6" />
                </symbol>
                <symbol id="i-image" viewBox="0 0 24 24">
                    <rect x="3" y="4" width="18" height="16" rx="2" />
                    <circle cx="8.5" cy="9" r="1.5" />
                    <path d="m21 15-5-5-8 8" />
                </symbol>
                <symbol id="i-eye" viewBox="0 0 24 24">
                    <path d="M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z" />
                    <circle cx="12" cy="12" r="2.7" />
                </symbol>
                <symbol id="i-bulb" viewBox="0 0 24 24">
                    <path d="M9 18h6" />
                    <path d="M10 21h4" />
                    <path d="M8.2 14.5a6 6 0 1 1 7.6 0c-.7.5-1.1 1.2-1.1 2h-5.4c0-.8-.4-1.5-1.1-2Z" />
                </symbol>
                <symbol id="i-shuffle" viewBox="0 0 24 24">
                    <path d="M3 7h2.7c3.8 0 5 10 8.8 10H20" />
                    <path d="M3 17h2.7c1.5 0 2.7-1.4 3.7-3.1" />
                    <path d="M14 7h6" />
                    <path d="m17 4 3 3-3 3" />
                    <path d="m17 14 3 3-3 3" />
                </symbol>
                <symbol id="i-fit" viewBox="0 0 24 24">
                    <path d="M9 4H4v5" />
                    <path d="M15 4h5v5" />
                    <path d="M9 20H4v-5" />
                    <path d="M15 20h5v-5" />
                </symbol>
                <symbol id="i-clock" viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3.3 2" />
                </symbol>
                <symbol id="i-plus" viewBox="0 0 24 24">
                    <path d="M12 5v14M5 12h14" />
                </symbol>
                <symbol id="i-minus" viewBox="0 0 24 24">
                    <path d="M5 12h14" />
                </symbol>
                <symbol id="i-close" viewBox="0 0 24 24">
                    <path d="m6 6 12 12M18 6 6 18" />
                </symbol>
                <symbol id="i-unstack" viewBox="0 0 24 24">
                    <rect x="3" y="8" width="11" height="11" rx="2" />
                    <path d="M8 8V6a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-2" />
                    <path d="M14 12h5" />
                    <path d="m16.5 9.5 2.5 2.5-2.5 2.5" />
                </symbol>
                <symbol id="i-group" viewBox="0 0 24 24">
                    <rect x="3" y="5" width="18" height="14" rx="2.5" stroke-dasharray="3 2.5" />
                    <path d="M12 9v6M9 12h6" />
                </symbol>
                <symbol id="i-map" viewBox="0 0 24 24">
                    <path d="m3 6 6-2 6 2 6-2v14l-6 2-6-2-6 2Z" />
                    <path d="M9 4v14M15 6v14" />
                </symbol>
                <symbol id="i-edge" viewBox="0 0 24 24">
                    <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />
                </symbol>
                <symbol id="i-rotate" viewBox="0 0 24 24">
                    <path d="M4.5 12a7.5 7.5 0 1 0 2.6-5.7" />
                    <path d="M4 4.5v4.2h4.2" />
                    <path d="M12 8.5v4l2.7 1.6" />
                </symbol>
                <symbol id="i-spark" viewBox="0 0 24 24">
                    <path d="M12 3c.5 4.4 2.1 6 6.5 6.5-4.4.5-6 2.1-6.5 6.5-.5-4.4-2.1-6-6.5-6.5C9.9 9 11.5 7.4 12 3Z" />
                    <path d="M19 16c.2 1.6.9 2.3 2.5 2.5-1.6.2-2.3.9-2.5 2.5-.2-1.6-.9-2.3-2.5-2.5 1.6-.2 2.3-.9 2.5-2.5Z" />
                </symbol>
                <symbol id="i-arrange" viewBox="0 0 24 24">
                    <rect x="3" y="4" width="7" height="7" rx="1.5" />
                    <rect x="14" y="4" width="7" height="7" rx="1.5" />
                    <rect x="3" y="13" width="7" height="7" rx="1.5" />
                    <rect x="14" y="13" width="7" height="7" rx="1.5" />
                </symbol>
                <symbol id="i-swap" viewBox="0 0 24 24">
                    <path d="M4 8h13" />
                    <path d="m14 5 3 3-3 3" />
                    <path d="M20 16H7" />
                    <path d="m10 13-3 3 3 3" />
                </symbol>
                <symbol id="i-lock" viewBox="0 0 24 24">
                    <rect x="5" y="10.5" width="14" height="10" rx="2.5" />
                    <path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5" />
                    <path d="M12 14.5v2.5" />
                </symbol>
                <symbol id="i-live" viewBox="0 0 24 24">
                    <circle cx="12" cy="12" r="2.2" />
                    <path d="M8.2 8.2a5.4 5.4 0 0 0 0 7.6" />
                    <path d="M15.8 8.2a5.4 5.4 0 0 1 0 7.6" />
                    <path d="M5.2 5.2a9.6 9.6 0 0 0 0 13.6" />
                    <path d="M18.8 5.2a9.6 9.6 0 0 1 0 13.6" />
                </symbol>
            </svg>
</template>
