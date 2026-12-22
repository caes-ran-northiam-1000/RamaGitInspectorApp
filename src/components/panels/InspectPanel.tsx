import { useState } from "react";
import { HealthPanel } from "./HealthPanel";
import { GitHubPanel } from "./GitHubPanel";

type InspectSection = "health" | "github";

export function InspectPanel() {
  const [section, setSection] = useState<InspectSection>("health");
  return (
    <div className="inspect-workspace panel">
      <header className="management-header">
        <div>
          <h2>Repository inspection</h2>
          <p className="muted">Review repository health, security signals and GitHub collaboration.</p>
        </div>
      </header>
      <nav className="management-tabs" aria-label="Inspection sections">
        <button aria-pressed={section === "health"} onClick={() => setSection("health")}>Health &amp; security</button>
        <button aria-pressed={section === "github"} onClick={() => setSection("github")}>GitHub</button>
      </nav>
      <div className="management-content">
        {section === "health" ? <HealthPanel /> : <GitHubPanel />}
      </div>
    </div>
  );
}
