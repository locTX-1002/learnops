"use client";

import { useCallback, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { usePreferences } from "@/features/preferences/preferences-provider";
import { handleSpotlightLeave, handleSpotlightMove } from "./pointer-tilt";

type TabId = "tones" | "bughunt" | "pdf";
const TAB_ORDER: readonly TabId[] = ["tones", "bughunt", "pdf"];

interface ToneSpec {
  id: number;
  syllable: string;
  mark: string;
  path: string;
  startY: number;
  endY: number;
  freqs: readonly [number, number, number];
  barCount: number;
}

const TONES: readonly ToneSpec[] = [
  {
    id: 1,
    syllable: "mā",
    mark: "55",
    path: "M 28 24 C 95 24, 185 24, 252 24",
    startY: 24,
    endY: 24,
    freqs: [440, 440, 440],
    barCount: 7,
  },
  {
    id: 2,
    syllable: "má",
    mark: "35",
    path: "M 28 74 C 102 64, 178 42, 252 22",
    startY: 74,
    endY: 22,
    freqs: [294, 370, 466],
    barCount: 7,
  },
  {
    id: 3,
    syllable: "mǎ",
    mark: "214",
    path: "M 28 76 C 78 96, 122 106, 148 102 C 188 94, 220 62, 252 38",
    startY: 76,
    endY: 38,
    freqs: [275, 196, 360],
    barCount: 7,
  },
  {
    id: 4,
    syllable: "mà",
    mark: "51",
    path: "M 28 20 C 96 42, 182 78, 252 104",
    startY: 20,
    endY: 104,
    freqs: [494, 330, 210],
    barCount: 7,
  },
];

function playToneAudio(freqs: readonly [number, number, number]) {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "triangle";
    const now = ctx.currentTime;
    osc.frequency.setValueAtTime(freqs[0], now);
    osc.frequency.exponentialRampToValueAtTime(freqs[1], now + 0.16);
    osc.frequency.exponentialRampToValueAtTime(freqs[2], now + 0.38);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.11, now + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.44);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.46);
    window.setTimeout(() => void ctx.close(), 600);
  } catch {
    // Ignore audio context blocks gracefully.
  }
}

export function PreviewTabs() {
  const { t } = usePreferences();
  const [active, setActive] = useState<TabId>("tones");
  const [toneIndex, setToneIndex] = useState(2);
  const [tonePulse, setTonePulse] = useState(0);
  const [bugFixed, setBugFixed] = useState(false);
  const [bugScanning, setBugScanning] = useState(false);
  const [pdfRun, setPdfRun] = useState(1);
  const bugTimerRef = useRef<number>(0);

  useEffect(() => () => window.clearTimeout(bugTimerRef.current), []);

  const activeIdx = TAB_ORDER.indexOf(active);
  const tone = TONES[toneIndex] ?? TONES[0]!;

  const selectTone = useCallback((idx: number, withSound: boolean) => {
    setToneIndex(idx);
    setTonePulse((n) => n + 1);
    if (withSound) playToneAudio(TONES[idx]!.freqs);
  }, []);

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    let nextIdx = activeIdx;
    if (event.key === "ArrowRight") nextIdx = (activeIdx + 1) % TAB_ORDER.length;
    else if (event.key === "ArrowLeft") nextIdx = (activeIdx - 1 + TAB_ORDER.length) % TAB_ORDER.length;
    else return;
    event.preventDefault();
    const nextTab = TAB_ORDER[nextIdx]!;
    setActive(nextTab);
    document.getElementById(`preview-tab-${nextTab}`)?.focus();
  };

  const triggerBugFix = () => {
    if (bugFixed) {
      setBugFixed(false);
      setBugScanning(false);
      return;
    }
    setBugScanning(true);
    window.clearTimeout(bugTimerRef.current);
    bugTimerRef.current = window.setTimeout(() => {
      setBugFixed(true);
      setBugScanning(false);
    }, 520);
  };

  const toneMeta = [
    { label: t("landing.tone1Label"), desc: t("landing.tone1Desc") },
    { label: t("landing.tone2Label"), desc: t("landing.tone2Desc") },
    { label: t("landing.tone3Label"), desc: t("landing.tone3Desc") },
    { label: t("landing.tone4Label"), desc: t("landing.tone4Desc") },
  ];

  const pdfWeeks = [
    { num: "01", week: t("landing.pdfWeek1"), topic: t("landing.pdfTopic1") },
    { num: "02", week: t("landing.pdfWeek2"), topic: t("landing.pdfTopic2") },
    { num: "03", week: t("landing.pdfWeek3"), topic: t("landing.pdfTopic3") },
    { num: "04", week: t("landing.pdfWeek4"), topic: t("landing.pdfTopic4") },
  ];

  return (
    <section className="preview-section" aria-labelledby="preview-heading">
      <div className="preview-header">
        <h2 id="preview-heading">{t("landing.previewTitle")}</h2>
        <p>{t("landing.previewBody")}</p>
      </div>

      <div
        className="preview-card spotlight-card"
        onPointerMove={handleSpotlightMove}
        onPointerLeave={handleSpotlightLeave}
      >
        <div
          className="preview-tablist"
          role="tablist"
          aria-label={t("landing.previewTabsLabel")}
          data-active-tab={activeIdx}
        >
          <span className="preview-tab-pill" aria-hidden="true" />
          <button
            id="preview-tab-tones"
            type="button"
            role="tab"
            className="preview-tab"
            aria-selected={active === "tones"}
            aria-controls="preview-panel-tones"
            tabIndex={active === "tones" ? 0 : -1}
            onClick={() => setActive("tones")}
            onKeyDown={handleTabKeyDown}
          >
            {t("landing.tabTones")}
          </button>
          <button
            id="preview-tab-bughunt"
            type="button"
            role="tab"
            className="preview-tab"
            aria-selected={active === "bughunt"}
            aria-controls="preview-panel-bughunt"
            tabIndex={active === "bughunt" ? 0 : -1}
            onClick={() => setActive("bughunt")}
            onKeyDown={handleTabKeyDown}
          >
            {t("landing.tabBugHunt")}
          </button>
          <button
            id="preview-tab-pdf"
            type="button"
            role="tab"
            className="preview-tab"
            aria-selected={active === "pdf"}
            aria-controls="preview-panel-pdf"
            tabIndex={active === "pdf" ? 0 : -1}
            onClick={() => {
              setActive("pdf");
              setPdfRun((n) => n + 1);
            }}
            onKeyDown={handleTabKeyDown}
          >
            {t("landing.tabPdf")}
          </button>
        </div>

        <div className="preview-body">
          {active === "tones" && (
            <div
              id="preview-panel-tones"
              role="tabpanel"
              aria-labelledby="preview-tab-tones"
              className="preview-panel preview-tones"
            >
              <div className="tone-stage">
                <div className="tone-readout">
                  <span className="tone-syllable">{tone.syllable}</span>
                  <span className="tone-mark">{tone.mark}</span>
                </div>
                <svg
                  key={`svg-${tone.id}-${tonePulse}`}
                  className="tone-svg"
                  viewBox="0 0 280 120"
                  role="img"
                  aria-label={`${tone.syllable} ${toneMeta[toneIndex]?.desc ?? ""}`}
                >
                  <line x1="20" y1="22" x2="260" y2="22" className="tone-grid" />
                  <line x1="20" y1="62" x2="260" y2="62" className="tone-grid" />
                  <line x1="20" y1="102" x2="260" y2="102" className="tone-grid" />
                  <path d={tone.path} className="tone-path-bg" />
                  <path d={tone.path} pathLength="1" className="tone-path" />
                  <circle cx="28" cy={tone.startY} r="5" className="tone-dot-start" />
                  <circle cx="252" cy={tone.endY} r="6.5" className="tone-dot-end" />
                </svg>
                <div className="tone-wave" data-tone={tone.id} key={`wave-${tone.id}-${tonePulse}`} aria-hidden="true">
                  {Array.from({ length: tone.barCount }, (_, idx) => (
                    <span key={idx} />
                  ))}
                </div>
              </div>

              <div className="tone-controls">
                <p className="preview-caption">{t("landing.toneCaption")}</p>
                <div className="tone-buttons">
                  {TONES.map((item, idx) => (
                    <button
                      key={item.id}
                      type="button"
                      className="tone-btn"
                      aria-pressed={idx === toneIndex}
                      onClick={() => selectTone(idx, true)}
                    >
                      <span className="tone-btn-glyph">{item.syllable}</span>
                      <span className="tone-btn-name">{toneMeta[idx]?.label}</span>
                      <span className="tone-btn-desc">{toneMeta[idx]?.desc}</span>
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  className="preview-action secondary-action"
                  onClick={() => selectTone(toneIndex, true)}
                >
                  {t("landing.tonePlay")}
                </button>
              </div>
            </div>
          )}

          {active === "bughunt" && (
            <div
              id="preview-panel-bughunt"
              role="tabpanel"
              aria-labelledby="preview-tab-bughunt"
              className="preview-panel preview-bughunt"
            >
              <div className="bug-head">
                <span className="bug-file">ProfileService.cs</span>
                <span className="bug-title">{t("landing.bugTitle")}</span>
              </div>

              <div className="bug-code" data-fixed={bugFixed ? "true" : "false"} data-scanning={bugScanning ? "true" : "false"}>
                <span className="bug-scan-bar" aria-hidden="true" />
                <div className="code-line">
                  <span className="ln">01</span>
                  <code>public string ReadName(User? user)</code>
                </div>
                <div className="code-line">
                  <span className="ln">02</span>
                  <code>{"{"}</code>
                </div>
                <div className={`code-line ${bugFixed ? "is-fixed" : "is-bug"}`}>
                  <span className="ln">03</span>
                  <code>
                    {bugFixed
                      ? '  var name = user?.Profile?.Name?.Trim() ?? "Guest";'
                      : "  var name = user.Profile.Name.Trim();"}
                  </code>
                </div>
                <div className="code-line">
                  <span className="ln">04</span>
                  <code>  return name;</code>
                </div>
                <div className="code-line">
                  <span className="ln">05</span>
                  <code>{"}"}</code>
                </div>
              </div>

              <div className="bug-footer">
                <p className={`bug-note ${bugFixed ? "is-fixed" : "is-bug"}`}>
                  {t(bugFixed ? "landing.bugAfter" : "landing.bugBefore")}
                </p>
                <button
                  type="button"
                  className="preview-action"
                  onClick={triggerBugFix}
                  disabled={bugScanning}
                >
                  {t(bugFixed ? "landing.bugReset" : "landing.bugFix")}
                </button>
              </div>
            </div>
          )}

          {active === "pdf" && (
            <div
              id="preview-panel-pdf"
              role="tabpanel"
              aria-labelledby="preview-tab-pdf"
              className="preview-panel preview-pdf"
              key={`pdf-${pdfRun}`}
            >
              <div className="pdf-source">
                <div className="pdf-sheet" aria-hidden="true">
                  <span className="pdf-laser" />
                  <div className="pdf-doc-badge">PDF</div>
                  <div className="pdf-line w-80" />
                  <div className="pdf-line w-60" />
                  <div className="pdf-line w-90" />
                  <div className="pdf-line w-70" />
                  <div className="pdf-line w-85" />
                  <div className="pdf-line w-50" />
                </div>
                <div className="pdf-meta">
                  <strong>{t("landing.pdfLabel")}</strong>
                  <span>{t("landing.pdfPages")}</span>
                </div>
              </div>

              <div className="pdf-output">
                <div className="pdf-cards">
                  {pdfWeeks.map((item, idx) => (
                    <div
                      key={item.num}
                      className="pdf-week-card"
                      data-card-i={idx}
                    >
                      <span className="pdf-week-num">{item.num}</span>
                      <strong>{item.week}</strong>
                      <span>{item.topic}</span>
                    </div>
                  ))}
                </div>
                <div className="pdf-footer">
                  <p className="preview-caption">{t("landing.pdfCaption")}</p>
                  <button
                    type="button"
                    className="preview-action secondary-action"
                    onClick={() => setPdfRun((n) => n + 1)}
                  >
                    {t("landing.pdfScan")}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
