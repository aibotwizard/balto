// UC-23 A6: the Balto extension for Chrome, downloaded from Balto's own address. The build puts
// the archive and a small file with its version under /downloads. Chrome installs with one click
// only from its Web Store, so the steps to load the unzipped folder stand beside the button.
// This block is the install guide, one of the four places with an illustration (foundations, 10).
import { useEffect, useState } from "react";
import { Button, ButtonAnchor, IconDownload } from "../design_system";
import styles from "./ExtensionDownload.module.css";

export const EXTENSION_ARCHIVE = "/downloads/balto-extension.zip";
const EXTENSION_FACTS = "/downloads/extension.json";

type Facts = { version: string; bytes: number };

function isFacts(value: unknown): value is Facts {
  const facts = value as Partial<Facts> | null;
  return typeof facts?.version === "string" && typeof facts.bytes === "number";
}

/** A browser window on a merge request, with the Balto panel on it. It repeats what the words say. */
function Picture() {
  return (
    <svg
      data-picture
      className={styles.picture}
      viewBox="0 0 360 140"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id="balto-ext-glow" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" className={styles.glowFrom} />
          <stop offset="1" className={styles.glowTo} />
        </linearGradient>
      </defs>
      <circle
        cx="300"
        cy="18"
        r="70"
        fill="url(#balto-ext-glow)"
        opacity=".55"
      />
      <circle
        cx="42"
        cy="124"
        r="46"
        fill="url(#balto-ext-glow)"
        opacity=".35"
      />

      {/* The browser window. */}
      <g className={styles.window}>
        <rect x="34" y="16" width="252" height="112" rx="12" />
      </g>
      <circle cx="50" cy="31" r="3" className={styles.dot} />
      <circle cx="60" cy="31" r="3" className={styles.dot} />
      <circle cx="70" cy="31" r="3" className={styles.dot} />
      <rect
        x="86"
        y="24"
        width="150"
        height="14"
        rx="7"
        className={styles.sunken}
      />
      {/* The extension's place in the toolbar. */}
      <rect
        x="250"
        y="22"
        width="18"
        height="18"
        rx="6"
        className={styles.badge}
      />
      <path
        d="M255.5 34.5 259 27.5l3.5 7M257 32h4"
        className={styles.badgeMark}
      />
      <path d="M34 46h252" className={styles.rule} />

      {/* The merge request: a title, its state and a few lines. */}
      <rect
        x="50"
        y="60"
        width="96"
        height="9"
        rx="4.5"
        className={styles.ink}
      />
      <rect x="50" y="78" width="34" height="12" rx="6" className={styles.ok} />
      <rect
        x="90"
        y="80"
        width="48"
        height="8"
        rx="4"
        className={styles.line}
      />
      <rect
        x="50"
        y="102"
        width="118"
        height="7"
        rx="3.5"
        className={styles.line}
      />
      <rect
        x="50"
        y="116"
        width="92"
        height="7"
        rx="3.5"
        className={styles.line}
      />

      {/* The Balto panel: who holds it, the clock, the two answers. */}
      <g className={styles.panel}>
        <rect x="196" y="54" width="132" height="70" rx="12" />
      </g>
      <circle cx="216" cy="74" r="9" className={styles.avatar} />
      <rect
        x="232"
        y="67"
        width="52"
        height="7"
        rx="3.5"
        className={styles.ink}
      />
      <rect
        x="232"
        y="79"
        width="34"
        height="6"
        rx="3"
        className={styles.line}
      />
      <rect
        x="290"
        y="66"
        width="28"
        height="14"
        rx="7"
        className={styles.clock}
      />
      <path d="M304 70v3.4l2.2 1.4" className={styles.clockHand} />
      <rect
        x="208"
        y="98"
        width="62"
        height="16"
        rx="8"
        className={styles.primary}
      />
      <rect
        x="276"
        y="98"
        width="42"
        height="16"
        rx="8"
        className={styles.sunken}
      />
    </svg>
  );
}

/** Copies this page's own address, the one the extension's popup asks for. */
function CopyAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      type="button"
      size="sm"
      variant="quiet"
      onClick={() =>
        void navigator.clipboard
          .writeText(address)
          .then(() => setCopied(true), () => setCopied(false))
      }
    >
      {copied ? "Copied" : "Copy"}
    </Button>
  );
}

export function ExtensionDownload() {
  const [facts, setFacts] = useState<Facts | null>(null);
  // The extension talks to the Balto that served this page.
  const origin = window.location.origin;

  useEffect(() => {
    const stop = new AbortController();
    fetch(EXTENSION_FACTS, { signal: stop.signal })
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) =>
        isFacts(body) && !stop.signal.aborted ? setFacts(body) : undefined,
      )
      // The download works without its version.
      .catch(() => undefined);
    return () => stop.abort();
  }, []);

  return (
    <section className={styles.block}>
      <div className={styles.layout}>
        <div className={styles.stage}>
          <Picture />
        </div>
        <div className={styles.body}>
          <div className={styles.intro}>
            <h2 className={styles.title}>The extension for Chrome</h2>
            <p className={styles.lead}>
              See whose move it is on the merge request&apos;s own page in
              GitLab.
            </p>
          </div>
          <div className={styles.get}>
            <ButtonAnchor
              href={EXTENSION_ARCHIVE}
              download
              variant="primary"
              label="Download the Balto extension for Chrome"
            >
              <IconDownload size={18} />
              Download
            </ButtonAnchor>
            {facts && (
              <span
                className={styles.facts}
              >{`Version ${facts.version} · ${Math.max(1, Math.round(facts.bytes / 1024))} KB`}</span>
            )}
          </div>
          <ol className={styles.steps}>
            <li>Unzip the file you downloaded.</li>
            <li>
              In Chrome, open <code>chrome://extensions</code>.
            </li>
            <li>Switch on &quot;Developer mode&quot;, at the top right.</li>
            <li>
              Choose &quot;Load unpacked&quot; and pick the unzipped folder.
            </li>
            <li>
              Click the Balto icon in the toolbar. Under &quot;Balto&apos;s
              address&quot;, type <code>{origin}</code>{" "}
              <CopyAddress address={origin} />
            </li>
            <li>
              Under &quot;API token&quot;, paste an API token. You create one
              under Settings, API tokens.
            </li>
          </ol>
        </div>
      </div>
    </section>
  );
}
