/**
 * Line glyph of each MedPulse app. The same shapes are drawn into the favicons and app icons
 * (tools/icons/build-portal-icons.mjs), so the sign-in page, the browser tab and the installed
 * app all carry one mark per portal.
 */
import type { Portal } from './portal-host';

export type AppMark = Portal | 'main';

const PATHS: Record<AppMark, string[]> = {
    main: ['M22 12h-4l-3 9L9 3l-3 9H2'],
    student: ['M22 9.5 12 4.5 2 9.5l10 5 10-5Z', 'M6 11.6v4.9c3.4 2.9 8.6 2.9 12 0v-4.9', 'M22 9.5v5.5'],
    admin: ['M12 21.5s7.5-3.6 7.5-9.6V5.4L12 2.5 4.5 5.4v6.5c0 6 7.5 9.6 7.5 9.6Z', 'm8.8 12 2.2 2.2 4.2-4.4'],
    patient: [
        'M19.5 13.6c1.5-1.5 2.5-3 2.5-5A5.1 5.1 0 0 0 16.9 3.5c-1.9 0-3.3.7-4.9 2.3C10.4 4.2 9 3.5 7.1 3.5A5.1 5.1 0 0 0 2 8.6c0 2 1 3.5 2.5 5L12 21Z',
        'M3.5 12h5l1.5-2.5 2.5 5 2-3.5h6',
    ],
    hospital: [
        'M12 6.5v5', 'M9.5 9h5', 'M17.5 21.5V4.5a2 2 0 0 0-2-2h-7a2 2 0 0 0-2 2v17', 'M6.5 11.5H4.5a2 2 0 0 0-2 2v8',
        'M17.5 11.5h2a2 2 0 0 1 2 2v8', 'M10 21.5v-4h4v4', 'M1.5 21.5h21',
    ],
};

export function PortalGlyph({ mark, size = 24, strokeWidth = 2, className }: { mark: AppMark; size?: number; strokeWidth?: number; className?: string }) {
    return (
        <svg className={className} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={strokeWidth}
            strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
            {PATHS[mark].map((d) => <path key={d} d={d} />)}
        </svg>
    );
}
