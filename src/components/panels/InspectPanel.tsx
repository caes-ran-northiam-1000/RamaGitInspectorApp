import { useState } from "react";
import { HealthPanel } from "./HealthPanel";
import { GitHubPanel } from "./GitHubPanel";

type InspectSection = "health" | "github";

const SECTIONS: { id: InspectSection; label: string; icon: string }[] = [
  { id: "health", label: "Health & Security", icon: "🛡️" },
  { id: "github", label: "GitHub", icon: "🐙" },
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
            <span className="inspect-nav-icon">{item.icon}</span>
            <span>{item.label}</span>
          </button>
        ))}
      </nav>
      
      <div className="inspect-panel-content">
        {section === "health" ? <HealthPanel /> : <GitHubPanel />}
      </div>
    </div>
  );
}
