import { useEffect, useRef } from 'react';
import { useNavigate } from 'react-router';
import { SITE_CONFIG } from '../../config/site';
import { useTheme } from '../../hooks/useTheme';
import { mountWhiteboard, type WhiteboardController } from './whiteboardEngine';

export default function WhiteboardPage() {
  const rootRef = useRef<HTMLDivElement>(null);
  const controllerRef = useRef<WhiteboardController | null>(null);
  const { theme, toggleTheme } = useTheme();
  const navigate = useNavigate();

  const toggleThemeRef = useRef(toggleTheme);
  const navigateRef = useRef(navigate);
  const initialThemeRef = useRef(theme);

  useEffect(() => {
    toggleThemeRef.current = toggleTheme;
  }, [toggleTheme]);

  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;

    const controller = mountWhiteboard(root, {
      theme: initialThemeRef.current,
      onToggleTheme: () => toggleThemeRef.current(),
      onGoHome: () => {
        void navigateRef.current('/');
      },
    });
    controllerRef.current = controller;

    return () => {
      controller.destroy();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.setTheme(theme);
  }, [theme]);

  return (
    <div ref={rootRef} className="wb-root" data-wb-theme={theme}>
      {/* Icon sprite */}
      <svg className="hidden" aria-hidden="true">
        <symbol id="i-home" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5.5 9.8V20a1 1 0 0 0 1 1h4v-6h3v6h4a1 1 0 0 0 1-1V9.8" />
        </symbol>

        <symbol id="i-select" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M5.2 3.4 18 11.1l-5.4 1.3-2.4 5.3z" fill="currentColor" stroke="none" />
          <path d="M5.2 3.4 18 11.1l-5.4 1.3-2.4 5.3z" />
          <path d="m13.6 13.2 4.9 5.1" />
        </symbol>
        <symbol id="i-hand" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M9 11V5.6a1.3 1.3 0 0 1 2.6 0V11" />
          <path d="M11.6 10.6V4.3a1.3 1.3 0 0 1 2.6 0v6.3" />
          <path d="M14.2 11V6.2a1.3 1.3 0 0 1 2.6 0V13" />
          <path d="M16.8 9.6a1.3 1.3 0 0 1 2.6 0v4.9c0 3.4-2.6 6-6 6h-1.2c-2 0-3.3-.8-4.2-2.3l-2.6-4.4a1.3 1.3 0 0 1 2.2-1.4L9 14.4" />
          <path d="M9 14.4V6.6" />
        </symbol>
        <symbol id="i-pen" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 20.5c0-2.4.8-4 2.3-5.5l9-9a2.5 2.5 0 0 1 3.6 0l.6.6a2.5 2.5 0 0 1 0 3.6l-9 9C8 20.7 6.4 21.5 3 20.5z" />
          <path d="m13.5 5.5 5 5" />
        </symbol>
        <symbol id="i-marker" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14.5 3.9a2 2 0 0 1 2.8 0l2.8 2.8a2 2 0 0 1 0 2.8l-8.3 8.3H6.4l-1.7-1.7z" />
          <path d="M4 21h16" />
          <path d="m12.7 5.7 5.6 5.6" />
        </symbol>
        <symbol id="i-eraser" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M19 20H9.5L3.9 14.4a2 2 0 0 1 0-2.8l8-8a2 2 0 0 1 2.8 0l5.6 5.6a2 2 0 0 1 0 2.8L13 20" />
          <path d="m8.5 7.5 8 8" />
        </symbol>
        <symbol id="i-rect" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <rect x="3.2" y="5.2" width="17.6" height="13.6" rx="2.6" />
        </symbol>
        <symbol id="i-ellipse" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9">
          <ellipse cx="12" cy="12" rx="8.8" ry="7" />
        </symbol>
        <symbol id="i-triangle" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <path d="M12 4.6 21 19.4H3z" />
        </symbol>
        <symbol id="i-line" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <path d="M4.5 19.5 19.5 4.5" />
        </symbol>
        <symbol id="i-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 12h15" />
          <path d="m13 6 6 6-6 6" />
        </symbol>
        <symbol id="i-text" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <path d="M5 6.5V5h14v1.5" />
          <path d="M12 5v14" />
          <path d="M9 19h6" />
        </symbol>
        <symbol id="i-sticky" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8l-6 6H6a2 2 0 0 1-2-2z" />
          <path d="M20 14h-4a2 2 0 0 0-2 2v4" />
        </symbol>
        <symbol id="i-mindmap" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <rect x="2.4" y="9.6" width="7" height="4.8" rx="2.4" />
          <rect x="14.6" y="3.4" width="7" height="4.4" rx="2.2" />
          <rect x="14.6" y="16.2" width="7" height="4.4" rx="2.2" />
          <path d="M9.4 12h2.4c.6 0 1 .4 1 1v3.4c0 .6.4 1 1 1h.8" />
          <path d="M9.4 12h2.4c.6 0 1-.4 1-1V7.6c0-.6.4-1 1-1h.8" />
        </symbol>
        <symbol id="i-link" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <circle cx="5.4" cy="18.6" r="2.6" />
          <circle cx="18.6" cy="5.4" r="2.6" />
          <path d="M7.6 16.4 16.4 7.6" strokeDasharray="2.6 2.8" />
        </symbol>
        <symbol id="i-laser" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
          <path d="M12 3v2.4M12 18.6V21M3 12h2.4M18.6 12H21M5.6 5.6l1.7 1.7M16.7 16.7l1.7 1.7M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7" />
        </symbol>
        <symbol id="i-image" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <rect x="3" y="4.6" width="18" height="14.8" rx="2.4" />
          <circle cx="8.6" cy="9.8" r="1.7" />
          <path d="m3.6 17.4 4.9-4.6a2 2 0 0 1 2.7 0l3.4 3.2a2 2 0 0 0 2.7 0l1.5-1.4a2 2 0 0 1 2.7 0l2 1.9" />
        </symbol>

        <symbol id="i-undo" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 8h9.5A5.5 5.5 0 0 1 19 13.5v0A5.5 5.5 0 0 1 13.5 19H7" />
          <path d="m7.5 4.5-3.6 3.6 3.6 3.6" />
        </symbol>
        <symbol id="i-redo" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20 8h-9.5A5.5 5.5 0 0 0 5 13.5v0A5.5 5.5 0 0 0 10.5 19H17" />
          <path d="m16.5 4.5 3.6 3.6-3.6 3.6" />
        </symbol>
        <symbol id="i-plus" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M12 5v14M5 12h14" />
        </symbol>
        <symbol id="i-minus" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M5 12h14" />
        </symbol>
        <symbol id="i-fit" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 9V5.8A1.8 1.8 0 0 1 5.8 4H9" />
          <path d="M15 4h3.2A1.8 1.8 0 0 1 20 5.8V9" />
          <path d="M20 15v3.2a1.8 1.8 0 0 1-1.8 1.8H15" />
          <path d="M9 20H5.8A1.8 1.8 0 0 1 4 18.2V15" />
        </symbol>
        <symbol id="i-timer" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <circle cx="12" cy="13.4" r="7.6" />
          <path d="M12 9.8v3.6l2.3 1.6" />
          <path d="M9.4 2.4h5.2" />
          <path d="m18.8 6.4 1.6-1.6" />
        </symbol>
        <symbol id="i-bell" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M18 8.6a6 6 0 1 0-12 0c0 6-2.4 7.4-2.4 7.4h16.8S18 14.6 18 8.6" />
          <path d="M13.7 20a2 2 0 0 1-3.4 0" />
        </symbol>
        <symbol id="i-dice" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8">
          <rect x="3.4" y="3.4" width="17.2" height="17.2" rx="4" />
          <circle cx="8.6" cy="8.6" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="15.4" cy="15.4" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="15.4" cy="8.6" r="1.35" fill="currentColor" stroke="none" />
          <circle cx="8.6" cy="15.4" r="1.35" fill="currentColor" stroke="none" />
        </symbol>
        <symbol id="i-pdf" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z" />
          <path d="M14 3v5h5" />
          <path d="M9 13.5h6M9 16.5h4" strokeLinecap="round" />
        </symbol>
        <symbol id="i-video" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <rect x="3" y="6" width="12.5" height="12" rx="2.2" />
          <path d="m15.5 10.6 4.3-2.6a.6.6 0 0 1 .9.5v7a.6.6 0 0 1-.9.5l-4.3-2.6z" />
        </symbol>
        <symbol id="i-audio" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 9.6v4.8h3.4L12 18.8V5.2L7.4 9.6z" />
          <path d="M15.4 9.2a4 4 0 0 1 0 5.6M18.1 6.6a7.7 7.7 0 0 1 0 10.8" />
        </symbol>
        <symbol id="i-youtube" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <rect x="2.4" y="5.4" width="19.2" height="13.2" rx="3.4" />
          <path d="m10.4 9.6 4.6 2.4-4.6 2.4z" fill="currentColor" stroke="none" />
        </symbol>
        <symbol id="i-download" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3.6v11" />
          <path d="m7.6 10.2 4.4 4.4 4.4-4.4" />
          <path d="M4 17.4v1.6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.6" />
        </symbol>
        <symbol id="i-upload" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 15.4v-11" />
          <path d="m7.6 8.8 4.4-4.4 4.4 4.4" />
          <path d="M4 17.4v1.6a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-1.6" />
        </symbol>
        <symbol id="i-dots" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="12" cy="5.2" r="1.85" />
          <circle cx="12" cy="12" r="1.85" />
          <circle cx="12" cy="18.8" r="1.85" />
        </symbol>
        <symbol id="i-grip" viewBox="0 0 24 24" fill="currentColor">
          <circle cx="8" cy="6" r="1.45" />
          <circle cx="16" cy="6" r="1.45" />
          <circle cx="8" cy="12" r="1.45" />
          <circle cx="16" cy="12" r="1.45" />
          <circle cx="8" cy="18" r="1.45" />
          <circle cx="16" cy="18" r="1.45" />
        </symbol>
        <symbol id="i-chevron-up" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 15 6-6 6 6" />
        </symbol>
        <symbol id="i-x" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
          <path d="M6 6l12 12M18 6 6 18" />
        </symbol>
        <symbol id="i-check" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round">
          <path d="m5 12.5 4.6 4.5L19 7" />
        </symbol>
        <symbol id="i-trash" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 6.5h15" />
          <path d="M9 6.5V5a1.5 1.5 0 0 1 1.5-1.5h3A1.5 1.5 0 0 1 15 5v1.5" />
          <path d="M6.5 6.5 7.4 19a2 2 0 0 0 2 1.9h5.2a2 2 0 0 0 2-1.9l.9-12.5" />
        </symbol>
        <symbol id="i-copy" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <rect x="8.6" y="8.6" width="12" height="12" rx="2.4" />
          <path d="M15.4 5.4v-.4a2 2 0 0 0-2-2H5.4a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h.4" strokeLinecap="round" />
        </symbol>
        <symbol id="i-pencil" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 20h4L20 8a2.4 2.4 0 0 0 0-3.4l-.6-.6a2.4 2.4 0 0 0-3.4 0L4 16z" />
        </symbol>
        <symbol id="i-clock" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <circle cx="12" cy="12" r="8.4" />
          <path d="M12 7.4V12l3 2" />
        </symbol>
        <symbol id="i-play" viewBox="0 0 24 24" fill="currentColor">
          <path d="M8 5.4 19 12 8 18.6z" />
        </symbol>
        <symbol id="i-pause" viewBox="0 0 24 24" fill="currentColor">
          <rect x="7" y="5" width="3.6" height="14" rx="1.2" />
          <rect x="13.4" y="5" width="3.6" height="14" rx="1.2" />
        </symbol>
        <symbol id="i-reset" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.2 11.2a8 8 0 1 1 1.6 5.6" />
          <path d="M3.4 5.4v5.6H9" />
        </symbol>
        <symbol id="i-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <circle cx="12" cy="12" r="4.2" />
          <path d="M12 2.6v2.2M12 19.2v2.2M2.6 12h2.2M19.2 12h2.2M5.4 5.4l1.6 1.6M17 17l1.6 1.6M18.6 5.4 17 7M7 17l-1.6 1.6" />
        </symbol>
        <symbol id="i-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M20.5 14.4A8.6 8.6 0 0 1 9.6 3.5a8.6 8.6 0 1 0 10.9 10.9" />
        </symbol>
        <symbol id="i-present" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M8.5 3.5h-3a2 2 0 0 0-2 2v3" />
          <path d="M15.5 3.5h3a2 2 0 0 1 2 2v3" />
          <path d="M20.5 15.5v3a2 2 0 0 1-2 2h-3" />
          <path d="M3.5 15.5v3a2 2 0 0 0 2 2h3" />
        </symbol>
        <symbol id="i-front" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <rect x="3.4" y="3.4" width="11" height="11" rx="2.2" />
          <path d="M9.6 20.6h9a2 2 0 0 0 2-2v-9" strokeLinecap="round" />
        </symbol>
        <symbol id="i-back" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round">
          <rect x="9.6" y="9.6" width="11" height="11" rx="2.2" />
          <path d="M14.4 3.4h-9a2 2 0 0 0-2 2v9" strokeLinecap="round" />
        </symbol>
        <symbol id="i-info" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round">
          <circle cx="12" cy="12" r="8.6" />
          <path d="M12 11.4v5" />
          <circle cx="12" cy="8.1" r=".4" fill="currentColor" />
        </symbol>
        <symbol id="i-warn" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M10.3 4.3 2.6 17.6A2 2 0 0 0 4.3 20.6h15.4a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0" />
          <path d="M12 9.6v4" />
          <circle cx="12" cy="16.8" r=".5" fill="currentColor" />
        </symbol>
        <symbol id="i-history" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3.6 12a8.4 8.4 0 1 0 2.5-6" />
          <path d="M3.2 3.4v4.4h4.4" />
          <path d="M12 7.8V12l3 1.8" />
        </symbol>
        <symbol id="i-grid" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <path d="M3.6 9.4h16.8M3.6 14.6h16.8M9.4 3.6v16.8M14.6 3.6v16.8" />
        </symbol>
        <symbol id="i-share" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="18" cy="5.4" r="2.8" />
          <circle cx="6" cy="12" r="2.8" />
          <circle cx="18" cy="18.6" r="2.8" />
          <path d="m8.5 10.6 7-3.8M8.5 13.4l7 3.8" />
        </symbol>
        <symbol id="i-users" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9.4" cy="8" r="3.4" />
          <path d="M2.6 20.2a6.8 6.8 0 0 1 13.6 0" />
          <path d="M16.4 5a3.4 3.4 0 0 1 0 6.6" />
          <path d="M18 14.4a6.8 6.8 0 0 1 3.4 5.8" />
        </symbol>
        <symbol id="i-eye" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2.2 12S5.6 5.6 12 5.6 21.8 12 21.8 12 18.4 18.4 12 18.4 2.2 12 2.2 12" />
          <circle cx="12" cy="12" r="3.1" />
        </symbol>
        <symbol id="i-lock" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round">
          <rect x="4.6" y="10.4" width="14.8" height="10.2" rx="2.4" />
          <path d="M8.2 10.4V7.6a3.8 3.8 0 0 1 7.6 0v2.8" strokeLinecap="round" />
        </symbol>
        <symbol id="i-keyboard" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round">
          <rect x="2.6" y="6" width="18.8" height="12" rx="2.4" />
          <path d="M6.4 9.8h.01M9.8 9.8h.01M13.2 9.8h.01M16.6 9.8h.01M6.4 13.2h.01M17.6 13.2h.01M9.4 14.4h5.2" />
        </symbol>
      </svg>

      <div id="app">
        {/* TOP BAR */}
        <header id="topbar">
          <a id="brand" href="/" title="Về trang chủ GV Star">
            <img src={SITE_CONFIG.logo} alt={SITE_CONFIG.name} className="wb-brand-logo" />
            <span className="word">
              <span className="brand-kicker">{SITE_CONFIG.name}</span>
              <span className="brand-class" id="brand-class">Bảng trắng</span>
            </span>
          </a>

          <span id="mode-chip" hidden />
          <div id="tabstrip" role="tablist" aria-label="Danh sách bảng" />
          <button type="button" className="tbtn" id="btn-new-tab" data-tip="Tạo bảng mới" aria-label="Tạo bảng mới">
            <svg><use href="#i-plus" /></svg>
          </button>

          <div className="tsep" />
          <div className="top-actions">
            <button type="button" className="tbtn" id="btn-undo" data-tip="Hoàn tác  Ctrl+Z" aria-label="Hoàn tác" disabled>
              <svg><use href="#i-undo" /></svg>
            </button>
            <button type="button" className="tbtn" id="btn-redo" data-tip="Làm lại  Ctrl+Shift+Z" aria-label="Làm lại" disabled>
              <svg><use href="#i-redo" /></svg>
            </button>
            <div className="tsep" />
            <button type="button" className="tbtn" id="btn-timer" data-tip="Đồng hồ đếm ngược" aria-label="Đồng hồ đếm ngược">
              <svg><use href="#i-timer" /></svg>
              <span className="cap">Hẹn giờ</span>
            </button>
            <button type="button" className="tbtn" id="btn-bell" data-tip="Rung chuông  (B)" aria-label="Rung chuông">
              <svg><use href="#i-bell" /></svg>
            </button>
            <button type="button" className="tbtn" id="btn-random" data-tip="Chọn ngẫu nhiên" aria-label="Chọn ngẫu nhiên">
              <svg><use href="#i-dice" /></svg>
              <span className="cap">Gọi tên</span>
            </button>
            <div className="tsep" />
            <button type="button" className="tbtn" id="btn-pdf" data-tip="Nhập tệp PDF" aria-label="Nhập tệp PDF">
              <svg><use href="#i-pdf" /></svg>
            </button>
            <button type="button" className="tbtn" id="btn-media" data-tip="Chèn ảnh, PDF, video, âm thanh" aria-label="Chèn đa phương tiện">
              <svg><use href="#i-video" /></svg>
              <span className="cap">Chèn</span>
            </button>
            <button type="button" className="tbtn" id="btn-present" data-tip="Chế độ trình chiếu  (F)" aria-label="Chế độ trình chiếu">
              <svg><use href="#i-present" /></svg>
            </button>
            <button type="button" className="tbtn" id="btn-more" data-tip="Thêm tùy chọn" aria-label="Thêm tùy chọn">
              <svg><use href="#i-dots" /></svg>
            </button>
            <span id="save-status" data-state="saved" title="Tự động lưu trên trình duyệt này">
              <span className="dot" />
              <span className="txt">Đã lưu trên máy</span>
            </span>
          </div>
        </header>

        {/* WORKSPACE */}
        <div id="workspace">
          <nav id="dock" aria-label="Công cụ bảng trắng">
            <div id="dock-inner">
              <div id="dock-marker" />
              <button type="button" className="tool" data-tool="select" data-tip="Chọn &amp; di chuyển  (V)">
                <svg><use href="#i-select" /></svg><span className="kbd">V</span>
              </button>
              <button type="button" className="tool" data-tool="hand" data-tip="Kéo mặt bảng  (H · hoặc giữ Space)">
                <svg><use href="#i-hand" /></svg><span className="kbd">H</span>
              </button>
              <div className="dock-sep" />
              <button type="button" className="tool" data-tool="pen" data-tip="Bút vẽ  (P)">
                <svg><use href="#i-pen" /></svg><span className="kbd">P</span>
              </button>
              <button type="button" className="tool" data-tool="highlighter" data-tip="Bút đánh dấu  (D)">
                <svg><use href="#i-marker" /></svg><span className="kbd">D</span>
              </button>
              <button type="button" className="tool" data-tool="eraser" data-tip="Tẩy  (E)">
                <svg><use href="#i-eraser" /></svg><span className="kbd">E</span>
              </button>
              <div className="dock-sep" />
              <button type="button" className="tool" data-tool="rect" data-tip="Hình chữ nhật  (R) — giữ Shift vẽ vuông">
                <svg><use href="#i-rect" /></svg><span className="kbd">R</span>
              </button>
              <button type="button" className="tool" data-tool="ellipse" data-tip="Hình bầu dục  (O) — giữ Shift vẽ tròn">
                <svg><use href="#i-ellipse" /></svg><span className="kbd">O</span>
              </button>
              <button type="button" className="tool" data-tool="line" data-tip="Đường thẳng  (L) — giữ Shift khóa 45°">
                <svg><use href="#i-line" /></svg><span className="kbd">L</span>
              </button>
              <button type="button" className="tool" data-tool="arrow" data-tip="Mũi tên  (A)">
                <svg><use href="#i-arrow" /></svg><span className="kbd">A</span>
              </button>
              <div className="dock-sep" />
              <button type="button" className="tool" data-tool="text" data-tip="Văn bản  (T)">
                <svg><use href="#i-text" /></svg><span className="kbd">T</span>
              </button>
              <button type="button" className="tool" data-tool="sticky" data-tip="Giấy ghi chú  (S)">
                <svg><use href="#i-sticky" /></svg><span className="kbd">S</span>
              </button>
              <button type="button" className="tool" data-tool="mindmap" data-tip="Sơ đồ tư duy  (M) — Tab nhánh con, Enter nhánh ngang">
                <svg><use href="#i-mindmap" /></svg><span className="kbd">M</span>
              </button>
              <button type="button" className="tool" data-tool="connector" data-tip="Đường nối  (C) — chọn 2 đối tượng">
                <svg><use href="#i-link" /></svg><span className="kbd">C</span>
              </button>
              <div className="dock-sep" />
              <button type="button" className="tool" data-tool="laser" data-tip="Bút chỉ laser  (X)">
                <svg><use href="#i-laser" /></svg><span className="kbd">X</span>
              </button>
            </div>

            {/* Pinned Home button at bottom of left dock */}
            <div id="dock-footer">
              <button
                type="button"
                id="btn-wb-home"
                className="tool wb-home-btn"
                data-tip="Trang chủ GV Star"
                aria-label="Về trang chủ GV Star"
              >
                <svg><use href="#i-home" /></svg>
              </button>
            </div>
          </nav>

          <div id="stage">
            <canvas id="c-bg" />
            <div id="media-layer" aria-label="Video và âm thanh trên bảng" />
            <canvas id="c-main" />
            <canvas id="c-ov" />

            {/* Floating style bar */}
            <div id="stylebar">
              <button
                type="button"
                className="stylebar-chrome"
                id="stylebar-drag"
                aria-label="Di chuyển thanh định dạng"
                title="Kéo để di chuyển · Nhấn đúp để đặt lại vị trí"
              >
                <svg><use href="#i-grip" /></svg>
              </button>
              <span id="stylebar-summary" aria-hidden="true">Thanh định dạng</span>
              <div id="stylebar-content">
                <div className="sb-group" id="sb-colors" />
                <div className="sb-sep" />
                <div className="sb-group sizes" id="sb-sizes" />
                <div className="sb-sep" id="sb-sep-extra" />
                <div className="sb-group" id="sb-extra" />
              </div>
              <button
                type="button"
                className="stylebar-chrome"
                id="stylebar-collapse"
                aria-label="Thu gọn thanh định dạng"
                aria-expanded="true"
                title="Thu gọn thanh định dạng"
              >
                <svg><use href="#i-chevron-up" /></svg>
              </button>
            </div>

            {/* Navigator & Zoom HUD */}
            <div id="navigator-hud" aria-label="Điều hướng mặt bảng">
              <div
                id="board-minimap"
                role="application"
                aria-label="Bản đồ thu nhỏ. Nhấn giữ và kéo để di chuyển trên bảng."
                tabIndex={0}
              >
                <canvas id="minimap-canvas" />
                <span className="minimap-label">Bản đồ</span>
              </div>
              <div id="zoom-hud">
                <button type="button" id="zoom-out" data-tip="Thu nhỏ  (Ctrl−)" aria-label="Thu nhỏ">
                  <svg><use href="#i-minus" /></svg>
                </button>
                <button type="button" id="zoom-val" data-tip="Mức thu phóng" aria-haspopup="menu" aria-controls="zoom-menu">
                  100%
                </button>
                <button type="button" id="zoom-in" data-tip="Phóng to  (Ctrl+)" aria-label="Phóng to">
                  <svg><use href="#i-plus" /></svg>
                </button>
                <button
                  type="button"
                  id="zoom-fit"
                  data-tip="Bản đồ · Nhấn để vừa toàn bộ nội dung  (Shift+1)"
                  aria-label="Bản đồ thu nhỏ và vừa nội dung"
                  aria-expanded="false"
                  aria-controls="board-minimap"
                >
                  <svg><use href="#i-fit" /></svg>
                </button>
              </div>
            </div>

            <div id="stage-hint" />
            <button type="button" id="help-btn" data-tip="Phím tắt &amp; mẹo dùng  (?)" aria-label="Trợ giúp">
              ?
            </button>

            <button type="button" id="present-exit">
              <svg className="h-3.5 w-3.5"><use href="#i-x" /></svg> Thoát trình chiếu <span className="opacity-60">Esc</span>
            </button>
            <div id="present-dock">
              <button type="button" className="tool" data-tool="select" data-tip="Chọn"><svg><use href="#i-select" /></svg></button>
              <button type="button" className="tool" data-tool="pen" data-tip="Bút vẽ"><svg><use href="#i-pen" /></svg></button>
              <button type="button" className="tool" data-tool="highlighter" data-tip="Bút nhớ"><svg><use href="#i-marker" /></svg></button>
              <button type="button" className="tool" data-tool="eraser" data-tip="Tẩy"><svg><use href="#i-eraser" /></svg></button>
              <button type="button" className="tool" data-tool="laser" data-tip="Laser"><svg><use href="#i-laser" /></svg></button>
            </div>

            {/* Floating countdown timer */}
            <div id="timer">
              <div id="timer-ring">
                <svg id="timer-svg" viewBox="0 0 150 150">
                  <circle id="timer-track" cx="75" cy="75" r="66" strokeWidth="9" />
                  <circle id="timer-prog" cx="75" cy="75" r="66" strokeWidth="9" />
                </svg>
                <div id="timer-display">05:00</div>
              </div>
              <div id="timer-presets">
                <button type="button" data-secs="60">1p</button>
                <button type="button" data-secs="120">2p</button>
                <button type="button" data-secs="300">5p</button>
                <button type="button" data-secs="600">10p</button>
                <button type="button" data-secs="900">15p</button>
              </div>
              <div id="timer-controls">
                <button type="button" id="timer-toggle" className="primary">
                  <svg><use href="#i-play" /></svg><span>Bắt đầu</span>
                </button>
                <button type="button" id="timer-reset" data-tip="Đặt lại"><svg><use href="#i-reset" /></svg></button>
                <button type="button" id="timer-edit" data-tip="Tùy chỉnh thời gian"><svg><use href="#i-pencil" /></svg></button>
                <button type="button" id="timer-bigger" data-tip="Phóng to">A+</button>
                <button type="button" id="timer-smaller" data-tip="Thu nhỏ">A−</button>
                <button type="button" id="timer-hide" data-tip="Đóng"><svg><use href="#i-x" /></svg></button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* CONTEXT MENUS */}
      <div className="menu" id="tab-menu">
        <button type="button" data-act="rename"><svg><use href="#i-pencil" /></svg>Đổi tên<span className="sc">F2</span></button>
        <button type="button" data-act="duplicate"><svg><use href="#i-copy" /></svg>Nhân bản bảng</button>
        <button type="button" data-act="export"><svg><use href="#i-download" /></svg>Lưu bảng thành tệp…</button>
        <button type="button" data-act="history"><svg><use href="#i-history" /></svg>Lịch sử phiên bản…</button>
        <div className="menu-sep" />
        <div className="swatches" id="tab-colors" />
        <div className="menu-sep" />
        <button type="button" data-act="clear"><svg><use href="#i-eraser" /></svg>Xóa sạch nội dung</button>
        <button type="button" data-act="close" className="danger"><svg><use href="#i-x" /></svg>Đóng bảng</button>
      </div>

      <div className="menu" id="media-menu">
        <button type="button" data-act="image"><svg><use href="#i-image" /></svg>Chèn hình ảnh…</button>
        <button type="button" data-act="pdf"><svg><use href="#i-pdf" /></svg>Nhập trang PDF…</button>
        <div className="menu-sep" />
        <button type="button" data-act="video"><svg><use href="#i-video" /></svg>Tệp video…<span className="sc" id="mm-video-cap">90 MB</span></button>
        <button type="button" data-act="audio"><svg><use href="#i-audio" /></svg>Tệp âm thanh…<span className="sc" id="mm-audio-cap">50 MB</span></button>
        <button type="button" data-act="youtube"><svg><use href="#i-youtube" /></svg>Liên kết YouTube…<span className="sc">nhúng</span></button>
      </div>

      <div className="menu" id="zoom-menu" role="menu" aria-label="Mức thu phóng">
        <button type="button" data-act="fit"><svg><use href="#i-fit" /></svg>Vừa toàn bộ nội dung <span className="kbd">⇧1</span></button>
        <button type="button" data-act="reset"><svg><use href="#i-select" /></svg>Về vị trí gốc · 100% <span className="kbd">0</span></button>
        <div className="zoom-presets">
          <button type="button" data-zoom="50">50%</button>
          <button type="button" data-zoom="75">75%</button>
          <button type="button" data-zoom="100">100%</button>
          <button type="button" data-zoom="125">125%</button>
          <button type="button" data-zoom="150">150%</button>
          <button type="button" data-zoom="200">200%</button>
          <button type="button" data-zoom="300">300%</button>
        </div>
        <p className="menu-note">Cuộn chuột để thu phóng · giữ Space + kéo để di chuyển bảng</p>
      </div>

      <div className="menu" id="more-menu">
        <button type="button" data-act="save"><svg><use href="#i-download" /></svg>Lưu bảng thành tệp…</button>
        <button type="button" data-act="load"><svg><use href="#i-upload" /></svg>Mở bảng đã lưu…</button>
        <button type="button" data-act="png"><svg><use href="#i-image" /></svg>Xuất ảnh (PNG)</button>
        <div className="menu-sep" />
        <button type="button" data-act="image"><svg><use href="#i-image" /></svg>Chèn hình ảnh…</button>
        <button type="button" data-act="history"><svg><use href="#i-history" /></svg>Lịch sử phiên bản…</button>
        <div className="menu-sep" />
        <button type="button" data-act="grid"><svg><use href="#i-grid" /></svg>Nền bảng<span className="sc" id="mm-grid">Chấm bi</span></button>
        <button type="button" data-act="theme"><svg><use href="#i-moon" /></svg>Giao diện<span className="sc" id="mm-theme">{theme === 'dark' ? 'Tối' : 'Sáng'}</span></button>
        <div className="menu-sep" />
        <button type="button" data-act="storage"><svg><use href="#i-info" /></svg>Bộ nhớ &amp; sao lưu…</button>
        <button type="button" data-act="help"><svg><use href="#i-keyboard" /></svg>Phím tắt &amp; hướng dẫn<span className="sc">?</span></button>
      </div>

      <div className="menu" id="obj-menu">
        <button type="button" data-act="duplicate"><svg><use href="#i-copy" /></svg>Nhân bản<span className="sc">Ctrl+D</span></button>
        <button type="button" data-act="front"><svg><use href="#i-front" /></svg>Đưa lên trên cùng<span className="sc">]</span></button>
        <button type="button" data-act="back"><svg><use href="#i-back" /></svg>Đưa xuống dưới cùng<span className="sc">[</span></button>
        <div className="menu-sep" />
        <button type="button" data-act="delete" className="danger"><svg><use href="#i-trash" /></svg>Xóa<span className="sc">⌫</span></button>
      </div>

      {/* MODALS */}
      <div className="overlay" id="m-timer">
        <div className="sheet max-w-[360px]">
          <div className="sheet-head">
            <span className="ico"><svg><use href="#i-clock" /></svg></span>
            <h2>Đặt thời gian đếm ngược</h2>
            <button type="button" className="x-btn" data-close aria-label="Đóng"><svg><use href="#i-x" /></svg></button>
          </div>
          <div className="sheet-body">
            <div className="row">
              <div className="field"><label htmlFor="t-hr">Giờ</label><input className="input" type="number" id="t-hr" min={0} max={23} defaultValue={0} /></div>
              <div className="field"><label htmlFor="t-min">Phút</label><input className="input" type="number" id="t-min" min={0} max={59} defaultValue={5} /></div>
              <div className="field"><label htmlFor="t-sec">Giây</label><input className="input" type="number" id="t-sec" min={0} max={59} defaultValue={0} /></div>
            </div>
            <label className="check">
              <input type="checkbox" id="t-chime" defaultChecked />
              <span className="box"><svg><use href="#i-check" /></svg></span>
              Rung chuông khi hết giờ
            </label>
          </div>
          <div className="sheet-foot">
            <button type="button" className="btn ghost" data-close>Hủy</button>
            <button type="button" className="btn primary" id="t-ok">Đặt hẹn giờ</button>
          </div>
        </div>
      </div>

      <div className="overlay" id="m-random">
        <div className="sheet">
          <div className="sheet-head">
            <span className="ico"><svg><use href="#i-dice" /></svg></span>
            <h2>Chọn ngẫu nhiên</h2>
            <button type="button" className="x-btn" data-close aria-label="Đóng"><svg><use href="#i-x" /></svg></button>
          </div>
          <div className="sheet-body">
            <div className="seg" id="picker-seg">
              <button type="button" className="on" data-pane="num">Chọn số</button>
              <button type="button" data-pane="name">Danh sách tên</button>
            </div>

            <div className="pane on mt-3.5" id="pane-num">
              <div className="row">
                <div className="field"><label htmlFor="num-from">Từ số</label><input className="input" type="number" id="num-from" defaultValue={1} /></div>
                <div className="field"><label htmlFor="num-to">Đến số</label><input className="input" type="number" id="num-to" defaultValue={30} /></div>
              </div>
              <label className="check">
                <input type="checkbox" id="num-norepeat" defaultChecked />
                <span className="box"><svg><use href="#i-check" /></svg></span>
                Không lặp lại cho đến khi đặt lại
              </label>
              <div className="pool-line" id="num-pool" />
            </div>

            <div className="pane mt-3.5" id="pane-name">
              <div className="field">
                <label htmlFor="name-list">Mỗi tên một dòng (hoặc cách nhau bằng dấu phẩy)</label>
                <textarea className="input" id="name-list" placeholder={'An\nBảo\nChâu\nDũng'} />
              </div>
              <label className="check">
                <input type="checkbox" id="name-norepeat" defaultChecked />
                <span className="box"><svg><use href="#i-check" /></svg></span>
                Không lặp lại cho đến khi đặt lại
              </label>
              <div className="pool-line" id="name-pool" />
            </div>

            <div id="picker-stage">
              <div id="picker-out" className="idle">Nhấn Chọn ngẫu nhiên để bắt đầu</div>
            </div>
          </div>
          <div className="sheet-foot">
            <button type="button" className="btn ghost" id="picker-reset"><svg><use href="#i-reset" /></svg>Đặt lại</button>
            <div className="spacer" />
            <button type="button" className="btn ghost" id="picker-send">Đưa lên bảng</button>
            <button type="button" className="btn primary" id="picker-pick"><svg><use href="#i-dice" /></svg>Chọn</button>
          </div>
        </div>
      </div>

      <div className="overlay" id="m-youtube">
        <div className="sheet max-w-[440px]">
          <div className="sheet-head">
            <span className="ico"><svg><use href="#i-youtube" /></svg></span>
            <h2>Chèn video YouTube</h2>
            <button type="button" className="x-btn" data-close aria-label="Đóng"><svg><use href="#i-x" /></svg></button>
          </div>
          <div className="sheet-body">
            <div className="field">
              <label htmlFor="yt-url">Dán liên kết hoặc mã video YouTube</label>
              <input
                className="input"
                type="url"
                id="yt-url"
                placeholder="https://www.youtube.com/watch?v=..."
                autoComplete="off"
              />
            </div>
            <p className="hint">Video phát trực tiếp từ YouTube nên không chiếm dung lượng lưu trữ trình duyệt. Bạn có thể viết trực tiếp lên video khi đang chiếu.</p>
            <p id="yt-err" className="mt-2 text-xs text-danger" hidden />
          </div>
          <div className="sheet-foot">
            <button type="button" className="btn ghost" data-close>Hủy</button>
            <button type="button" className="btn primary" id="yt-ok">Chèn video</button>
          </div>
        </div>
      </div>

      <div className="overlay" id="m-history">
        <div className="sheet">
          <div className="sheet-head">
            <span className="ico"><svg><use href="#i-history" /></svg></span>
            <h2>Lịch sử phiên bản</h2>
            <button type="button" className="x-btn" data-close aria-label="Đóng"><svg><use href="#i-x" /></svg></button>
          </div>
          <div className="sheet-body">
            <p className="hint mb-2.5">
              Bảng trắng tự động lưu các mốc phiên bản gần đây trên trình duyệt này. Khi khôi phục, trạng thái hiện tại luôn được chụp lại trước để tránh mất dữ liệu.
            </p>
            <div id="history-list" />
          </div>
          <div className="sheet-foot">
            <button type="button" className="btn ghost" data-close>Đóng</button>
          </div>
        </div>
      </div>

      <div className="overlay" id="m-storage">
        <div className="sheet">
          <div className="sheet-head">
            <span className="ico"><svg><use href="#i-info" /></svg></span>
            <h2>Bộ nhớ &amp; sao lưu</h2>
            <button type="button" className="x-btn" data-close aria-label="Đóng"><svg><use href="#i-x" /></svg></button>
          </div>
          <div className="sheet-body">
            <div id="storage-body" />
          </div>
          <div className="sheet-foot">
            <button type="button" className="btn ghost" id="btn-backup-all">
              <svg><use href="#i-download" /></svg>Sao lưu tất cả
            </button>
            <div className="spacer" />
            <button type="button" className="btn ghost" data-close>Đóng</button>
          </div>
        </div>
      </div>

      <div className="overlay" id="m-help">
        <div className="sheet wide">
          <div className="sheet-head">
            <span className="ico"><svg><use href="#i-keyboard" /></svg></span>
            <h2>Phím tắt &amp; hướng dẫn</h2>
            <button type="button" className="x-btn" data-close aria-label="Đóng"><svg><use href="#i-x" /></svg></button>
          </div>
          <div className="sheet-body" id="help-body" />
          <div className="sheet-foot">
            <button type="button" className="btn primary" data-close>Đã hiểu</button>
          </div>
        </div>
      </div>

      <div className="overlay" id="m-confirm">
        <div className="sheet max-w-[400px]">
          <div className="sheet-head">
            <span className="ico" id="confirm-ico"><svg><use href="#i-warn" /></svg></span>
            <h2 id="confirm-title">Xác nhận thao tác</h2>
          </div>
          <div className="sheet-body">
            <p className="hint text-[13px] text-[var(--ink-2)]" id="confirm-msg" />
          </div>
          <div className="sheet-foot">
            <button type="button" className="btn ghost" id="confirm-no">Hủy</button>
            <button type="button" className="btn primary" id="confirm-yes">Xác nhận</button>
          </div>
        </div>
      </div>

      <div id="toasts" />

      <input type="file" id="f-pdf" accept="application/pdf" hidden />
      <input type="file" id="f-board" accept=".json,application/json" hidden />
      <input type="file" id="f-image" accept="image/*" multiple hidden />
      <input type="file" id="f-video" accept="video/*" hidden />
      <input type="file" id="f-audio" accept="audio/*" hidden />

      <div id="boot">
        <div className="inner">
          <img src={SITE_CONFIG.logo} alt={SITE_CONFIG.name} className="wb-boot-logo" />
          <span className="label" id="boot-label">Đang mở bảng trắng…</span>
        </div>
      </div>
    </div>
  );
}
