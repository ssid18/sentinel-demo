
import React, { useState, useEffect } from 'react';
import { User, Repository, DashboardView, AlertRecord, ScanRecord } from '../types';
import { getScansForRepo, getAllAlerts, getAllScans } from '../services/dbService';
import { AlertTriangleIcon, StarIcon, GithubIcon, HistoryIcon, CheckCircleIcon, PullRequestIcon, GitBranchIcon } from './icons';
import { useToast } from './ToastContext';
import { motion } from 'framer-motion';

interface MonitoredRepo extends Repository {
    issueCounts: {
        critical: number;
        high: number;
        medium: number;
        low: number;
        total: number;
    };
}

// FIX: Correctly define RecentEvent as a discriminated union. This allows TypeScript to correctly narrow the type based on `eventType`, resolving errors when accessing properties like `type` or `filePath`.
type RecentEvent = (AlertRecord & { eventType: 'alert' }) | (ScanRecord & { eventType: 'scan' });

interface DeveloperCommandCenterProps {
    user: User | null;
    repos: Repository[];
    setActiveView: (view: DashboardView) => void;
}


const DeveloperCommandCenter: React.FC<DeveloperCommandCenterProps> = ({ user, repos, setActiveView }) => {
    const [monitoredRepos, setMonitoredRepos] = useState<MonitoredRepo[]>([]);
    const [recentEvents, setRecentEvents] = useState<RecentEvent[]>([]);
    const { addToast } = useToast();

    useEffect(() => {
        const processDashboardData = async () => {
            // Process monitored repos
            const autoReviewRepos = repos.filter(r => r.autoReview);
            if (autoReviewRepos.length === 0) {
                setMonitoredRepos([]);
            } else {
                 try {
                    const enrichedRepos = await Promise.all(autoReviewRepos.map(async (repo) => {
                        const scans = await getScansForRepo(repo.full_name);
                        const allIssues = scans.flatMap(s => s.issues);
                        const issueCounts = {
                            critical: allIssues.filter(i => i.severity === 'Critical').length,
                            high: allIssues.filter(i => i.severity === 'High').length,
                            medium: allIssues.filter(i => i.severity === 'Medium').length,
                            low: allIssues.filter(i => i.severity === 'Low').length,
                            total: allIssues.length,
                        };
                        return { ...repo, issueCounts };
                    }));
                    setMonitoredRepos(enrichedRepos.sort((a,b) => b.issueCounts.critical - a.issueCounts.critical || b.issueCounts.high - a.issueCounts.high));
                } catch (error) {
                    console.error("Failed to fetch scan data for dashboard:", error);
                    addToast("Could not load repository scan data.", "error");
                }
            }
            
            // Process recent events
            try {
                const alerts = await getAllAlerts();
                const scans = await getAllScans();
                const formattedAlerts: RecentEvent[] = alerts.map(a => ({...a, eventType: 'alert'}));
                const formattedScans: RecentEvent[] = scans.map(s => ({...s, eventType: 'scan'}));

                const allEvents = [...formattedAlerts, ...formattedScans]
                    .sort((a, b) => b.timestamp - a.timestamp)
                    .slice(0, 10);
                
                setRecentEvents(allEvents);
            } catch (error) {
                console.error("Failed to fetch events for dashboard:", error);
                addToast("Could not load recent events.", "error");
            }
        };

        processDashboardData();
        // Set an interval to refresh the dashboard data periodically
        const interval = setInterval(processDashboardData, 10000); // Refresh every 10 seconds

        return () => clearInterval(interval);
    }, [repos, addToast]);
    
    const NextAction: React.FC = () => {
        const highestRiskRepo = monitoredRepos[0];
        let actionText = "All monitored repositories are looking secure. Good job!";
        let actionIcon = <CheckCircleIcon className="w-6 h-6 text-green-400" />;
        let buttonText = "Manage Repositories";
        let buttonAction = () => setActiveView('repositories');

        if (highestRiskRepo && highestRiskRepo.issueCounts.critical > 0) {
            actionText = `Address the ${highestRiskRepo.issueCounts.critical} critical issue(s) in ${highestRiskRepo.full_name}.`;
            actionIcon = <AlertTriangleIcon className="w-6 h-6 text-red-400" />;
            buttonText = "View Issues";
            buttonAction = () => handleCardClick(highestRiskRepo.full_name);
        } else if (highestRiskRepo && highestRiskRepo.issueCounts.high > 0) {
            actionText = `Review the ${highestRiskRepo.issueCounts.high} high-severity issue(s) in ${highestRiskRepo.full_name}.`;
            actionIcon = <AlertTriangleIcon className="w-6 h-6 text-orange-400" />;
            buttonText = "View Issues";
            buttonAction = () => handleCardClick(highestRiskRepo.full_name);
        }
        
        return (
            <div className="glass-effect p-6 rounded-lg flex items-center justify-between">
                <div className="flex items-center space-x-4">
                    {actionIcon}
                    <div>
                        <p className="font-semibold text-dark-text dark:text-white">Next Suggested Action</p>
                        <p className="text-sm text-medium-dark-text dark:text-medium-text">{actionText}</p>
                    </div>
                </div>
                <button onClick={buttonAction} className="btn-secondary py-2 px-4 text-sm">{buttonText}</button>
            </div>
        )
    };

    const handleCardClick = (repoFullName: string) => {
        localStorage.setItem('sentinel-selected-repo-pulse', repoFullName);
        setActiveView('securityPulse');
    };
    
    const EventItem: React.FC<{event: RecentEvent}> = ({ event }) => {
        const formatTimeAgo = (timestamp: number): string => {
            const seconds = Math.floor((Date.now() - timestamp) / 1000);
            if (seconds < 60) return `${seconds}s ago`;
            const minutes = Math.floor(seconds / 60);
            if (minutes < 60) return `${minutes}m ago`;
            const hours = Math.floor(minutes / 60);
            if (hours < 24) return `${hours}h ago`;
            const days = Math.floor(hours / 24);
            return `${days}d ago`;
        };

        let icon, text;
        if (event.eventType === 'alert' && event.type === 'PR_COMMENT') {
            icon = <PullRequestIcon className="w-4 h-4 text-brand-purple" />;
            text = `Posted comments to PR in ${event.repoFullName}`;
        } else if (event.eventType === 'scan') {
            icon = <GitBranchIcon className="w-4 h-4 text-brand-cyan" />;
            text = `Scanned ${event.filePath} in ${event.repoFullName}`;
        } else {
            icon = <HistoryIcon className="w-4 h-4 text-medium-text" />;
            text = "An unknown event occurred.";
        }

        return (
            <motion.li 
                layout
                initial={{ opacity: 0, y: -10 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex items-center space-x-3 text-sm"
            >
                <div className="flex-shrink-0">{icon}</div>
                <p className="flex-grow text-medium-dark-text dark:text-medium-text truncate">{text}</p>
                <span className="flex-shrink-0 text-xs text-medium-dark-text/70 dark:text-medium-text/70">{formatTimeAgo(event.timestamp)}</span>
            </motion.li>
        )
    }

    if (repos.length === 0 && !user?.github) {
         return (
            <div className="h-full w-full flex items-center justify-center p-4">
                 <div className="text-center glass-effect p-12 rounded-lg">
                    <GithubIcon className="w-16 h-16 mx-auto text-gray-400" />
                    <h2 className="text-2xl font-bold text-dark-text dark:text-white font-heading mt-4">Connect to GitHub</h2>
                    <p className="mt-2 max-w-sm text-medium-dark-text dark:text-medium-text">
                       Please connect your GitHub account in settings to add and monitor repositories.
                    </p>
                    <button onClick={() => setActiveView('settings')} className="mt-6 btn-primary">
                        Go to Settings
                    </button>
                </div>
            </div>
         )
    }
    
    if (repos.length > 0 && monitoredRepos.length === 0) {
         return (
            <div className="h-full w-full flex items-center justify-center p-4">
                 <div className="text-center glass-effect p-12 rounded-lg">
                    <h2 className="text-2xl font-bold text-dark-text dark:text-white font-heading">No Repositories are being Monitored</h2>
                    <p className="mt-2 max-w-sm text-medium-dark-text dark:text-medium-text">
                        Enable "Auto-Review" on your repositories to see them in the Command Center.
                    </p>
                    <button onClick={() => setActiveView('repositories')} className="mt-6 btn-primary">
                        Manage Repositories
                    </button>
                </div>
            </div>
         )
    }

    return (
        <div className="h-full w-full space-y-6 animate-fade-in-up">
             <div>
                <h1 className="text-3xl font-bold text-dark-text dark:text-white font-heading">Command Center</h1>
                <p className="mt-1 text-medium-dark-text dark:text-medium-text">Live security overview of your monitored repositories.</p>
            </div>
            
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
                 <div className="lg:col-span-2 space-y-6">
                    <NextAction />
                     <div>
                        <h2 className="text-xl font-bold font-heading text-dark-text dark:text-white mb-4">Monitored Repositories</h2>
                         <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {monitoredRepos.map(repo => (
                                <motion.div key={repo.id} whileHover={{ y: -4 }}>
                                    <div 
                                        onClick={() => handleCardClick(repo.full_name)}
                                        className="bg-light-secondary dark:bg-dark-secondary p-4 rounded-lg cursor-pointer border border-gray-200 dark:border-white/10 hover:border-brand-purple/50 transition-colors group"
                                    >
                                        <div className="flex justify-between items-start">
                                            <p className="font-bold text-dark-text dark:text-white truncate group-hover:text-brand-cyan">{repo.full_name}</p>
                                            <div className="flex items-center space-x-1 text-xs text-medium-dark-text dark:text-medium-text"><StarIcon className="w-3 h-3 text-yellow-500"/><span>{repo.stargazers_count}</span></div>
                                        </div>
                                        <div className="mt-3 flex items-center justify-between text-sm">
                                            <div className="text-center px-2">
                                                <p className="font-bold text-red-400 text-lg">{repo.issueCounts.critical}</p>
                                                <p className="text-xs text-medium-dark-text">Critical</p>
                                            </div>
                                            <div className="text-center px-2">
                                                <p className="font-bold text-orange-400 text-lg">{repo.issueCounts.high}</p>
                                                <p className="text-xs text-medium-dark-text">High</p>
                                            </div>
                                            <div className="text-center px-2">
                                                <p className="font-bold text-dark-text dark:text-white text-lg">{repo.issueCounts.total}</p>
                                                <p className="text-xs text-medium-dark-text">Total</p>
                                            </div>
                                        </div>
                                    </div>
                                </motion.div>
                            ))}
                         </div>
                    </div>
                 </div>
                 <div className="glass-effect p-4 rounded-lg flex flex-col min-h-[300px]">
                    <div className="flex-shrink-0 flex items-center space-x-3 mb-3">
                        <HistoryIcon className="w-5 h-5"/>
                        <h2 className="text-lg font-bold font-heading text-dark-text dark:text-white">Recent Events</h2>
                    </div>
                    <div className="mt-2 pt-2 border-t border-gray-200 dark:border-white/10 flex-grow overflow-y-auto min-h-0">
                        {recentEvents.length > 0 ? (
                            <ul className="space-y-3">
                                {recentEvents.map((event) => <EventItem key={`${event.id}-${event.timestamp}`} event={event} />)}
                            </ul>
                        ) : (
                             <p className="text-center text-xs text-medium-dark-text dark:text-medium-text pt-4">No recent activity. Perform a scan to see events here.</p>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

export default DeveloperCommandCenter;