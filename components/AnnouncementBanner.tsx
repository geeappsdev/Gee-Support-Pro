
import React from 'react';

const AnnouncementBanner = () => {
    return (
        <div className="bg-indigo-50 dark:bg-indigo-900/20 border-b border-indigo-200 dark:border-indigo-800/30 px-4 py-3 flex items-start sm:items-center justify-center gap-3 animate-fade-in-up">
            <div className="flex-shrink-0 w-8 h-8 rounded-full bg-indigo-100 dark:bg-indigo-900/40 flex items-center justify-center text-indigo-600 dark:text-indigo-400 mt-0.5 sm:mt-0">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.5" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" />
                </svg>
            </div>
            <div className="flex flex-col gap-1 max-w-2xl">
                <p className="text-[11px] leading-relaxed font-bold text-indigo-900 dark:text-indigo-200 uppercase tracking-widest">
                    Exclusive Supporter Access
                </p>
                <p className="text-[10px] font-medium text-indigo-600 dark:text-indigo-400">
                    You are running the Developer Edition with personal API key integration. All features are unlocked.
                </p>
            </div>
        </div>
    );
};

export default AnnouncementBanner;
