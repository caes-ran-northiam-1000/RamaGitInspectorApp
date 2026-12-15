import { useDialogStore } from "../../stores/dialogStore";
import { SHORTCUTS, displayCombo } from "../../features/help/shortcutList";
import { Modal } from "../common/Modal";
import { t } from "../../i18n";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.platform || navigator.userAgent);

/** Cheat sheet generated from the same list the keyboard handler is built on. */
export function ShortcutsDialog() {
  const close = useDialogStore((s) => s.close);
  const areas = Array.from(new Set(SHORTCUTS.map((s) => s.area)));
  return (
    <Modal title={t("shortcuts.title")} onClose={close} footer={<button onClick={close}>Close</button>}>
      <div style={{ display: "grid", gap: 12 }}>
        {areas.map((area) => (
          <section key={area} aria-label={area}>
            <h3 className="section-title">{area}</h3>
            <ul className="list">
              {SHORTCUTS.filter((s) => s.area === area).map((s) => (
                <li key={s.combo}>
                  <span className="grow">{s.label}</span>
                  <kbd className="mono">{displayCombo(s.combo, isMac)}</kbd>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </Modal>
  );
}
