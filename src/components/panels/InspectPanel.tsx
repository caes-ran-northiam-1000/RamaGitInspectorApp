import { useState } from "react";
import { HealthPanel } from "./HealthPanel";
import { GitHubPanel } from "./GitHubPanel";
import { QualityPanel } from "./QualityPanel";

type InspectSection = "health" | "quality" | "github";

const SECTIONS: { id: InspectSection; label: string }[] = [
  { id: "health", label: "Health & Security" },
  { id: "quality", label: "Quality Audit" },
  { id: "github", label: "GitHub" },
];

export function InspectPanel() {
  const [section, setSection] = useState<InspectSection>("health");
  
  return (
    <div className="inspect-panel panel">
      <div className="inspect-panel-header">
        <div>
          <h2>Repository Inspection</h2>
          <p className="muted">Review repository health, security signals, and GitHub collaboration</p>
        </div>
      </div>

      <nav className="inspect-panel-nav">
        {SECTIONS.map((item) => (
          <button
            key={item.id}
            className={`inspect-nav-item ${section === item.id ? 'active' : ''}`}
            onClick={() => setSection(item.id)}
          >
            <span>{item.label}</span>
          </button>
        ))}
      </nav>

      <div className="inspect-panel-content">
        {section === "health" ? <HealthPanel /> : section === "quality" ? <QualityPanel /> : <GitHubPanel />}
      </div>
    </div>
  );
}
