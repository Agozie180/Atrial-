export default function LoadingWorkspace() {
  return <div role="status" className="loading-workspace">
    <span className="sr-only">Loading your workspace</span>
    <div className="skeleton skeleton-title" /><div className="skeleton skeleton-banner" />
    <div className="stat-grid">{[0, 1, 2, 3].map((item) => <div className="skeleton skeleton-card" key={item} />)}</div>
    <div className="skeleton skeleton-banner" />
  </div>;
}
